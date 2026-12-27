import { strict as assert } from "node:assert";
import { once } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  canRefreshLicense, createActivationPrefill, failedLicenseRefresh, normalizeStoredLicense, postLicenseApi, serializeLicenseChanges
} from "./licenseGuard.ts";
import { readFlowSettings } from "../src/features/flow/settings.ts";
import {
  assertTrustedSender, checkedSettings, engineRequest, isHTTPS, isTrustedPage, launchEngine, migrateMachineId, parseReadyLine, writePrivateFile
} from "./runtimeGuard.ts";

function fixture(t) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "nerva test-"));
  t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
  return temp;
}

test("reject malformed startup frames, ports and non-local renderer windows", () => {
  assert.equal(parseReadyLine('{"ready":true,"port":23456}\n'), 23456);
  for (const raw of ["{}", "null", "123", "[]", ' {"ready":false,"port":80}', "a".repeat(300)]) {
    assert.throws(() => parseReadyLine(raw));
  }
  for (const port of [0, -1, 65536, 1.1, null, "23456"]) {
    assert.throws(() => parseReadyLine(JSON.stringify({ ready: true, port })));
  }
  assert.ok(isTrustedPage("nerva://renderer/overlay/flow", "nerva://renderer"));
  for (const value of ["file:///local", "nerva://activate", "nerva://other", "https://renderer",
    "nerva://name@renderer", "nerva://renderer:222", "invalid"]) {
    assert.equal(isTrustedPage(value, "nerva://renderer"), false);
  }
});

test("session token is scoped to the live engine and redirects are never followed", () => {
  const origin = "http://127.0.0.1:57123";
  const session = { origin, token: "fixture", child: { killed: false, exitCode: null, signalCode: null } };
  const local = engineRequest(origin + "/decode", { method: "POST" }, session);
  assert.equal(local.redirect, "error");
  assert.ok(local.headers.has("Authorization"));
  for (const url of ["https://example.org/v1/rewrite", "http://127.0.0.1:57124", "http://localhost:57123"]) {
    assert.equal(engineRequest(url, {}, session).headers.has("Authorization"), false);
  }
  session.child.killed = true;
  assert.equal(engineRequest(origin + "/decode", {}, session).headers.has("Authorization"), false);
});

test("reject multiline credentials and ambiguous model URLs", () => {
  for (const url of ["http://example.org", "https://u:p@example.org", "https://example.org/a?key=1", "bad"]) {
    assert.throws(() => checkedSettings({ DEEPSEEK_BASE_URL: url }));
  }
  assert.ok(isHTTPS("https://example.org/checkout"));
  assert.equal(isHTTPS("javascript:void(0)"), false);
  assert.throws(() => checkedSettings({ DEEPSEEK_BASE_URL: "https://example.org", DEEPSEEK_MODEL: "x\nOTHER=1" }));
});

test("atomic config replacement is private and never follows the destination symlink", t => {
  const temp = fixture(t);
  const file = path.join(temp, "profile", "env");
  const other = path.join(temp, "unrelated");
  fs.writeFileSync(other, "preserve");
  writePrivateFile(file, "first");
  assert.equal(fs.statSync(path.dirname(file)).mode & 0o777, 0o700);
  fs.unlinkSync(file);
  fs.symlinkSync(other, file);
  writePrivateFile(file, "second");
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  assert.equal(fs.readFileSync(file, "utf8"), "second");
  assert.equal(fs.readFileSync(other, "utf8"), "preserve");
  assert.deepEqual(fs.readdirSync(path.dirname(file)), ["env"]);
});

test("missing, malformed and stalled children fail closed", async t => {
  const home = fixture(t);
  const executable = path.join(home, "engine");
  const launch = () => launchEngine(executable, home, home, () => {}, 500);
  await assert.rejects(launch(), /did not start/);
  fs.writeFileSync(executable, "#!/bin/sh\nprintf 'bad response\\n'\n", { mode: 0o700 });
  await assert.rejects(launch(), /did not start/);
  fs.writeFileSync(executable, "#!/bin/sh\nexec /bin/sleep 5\n");
  await assert.rejects(launch(), /did not start/);
});

const packagedEngine = process.env.NERVA_TEST_PACKAGED_ENGINE || process.env.NERVA_TEST_SIGNED_ENGINE;
test("live packaged runtime requires its session and recovers from bad requests", {
  skip: !packagedEngine, timeout: 120000
}, async t => {
  const home = fixture(t);
  const session = await launchEngine(packagedEngine, home, home, () => {});
  t.after(async () => {
    if (session.child.exitCode === null && !session.child.signalCode) {
      const closed = once(session.child, "close");
      session.child.kill();
      await closed;
    }
  });
  const url = session.origin + "/decode";
  const post = raw => engineRequest(url, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ raw })
  }, session);
  assert.equal((await fetch(session.origin + "/health")).status, 401);
  const rejected = await fetch(url, post("a".repeat(2049)));
  assert.equal(rejected.status, 400);
  const body = await (await fetch(url, post("wozaixie code review"))).json();
  assert.equal(body.status, "ok");
  assert.equal(body.candidates[0]?.text, "我在写 code review");
  assert.equal((await fetch(url, { ...post("wo"), headers: { Origin: "https://example.org" } })).status, 403);
});

test("automatic cloud rewrite requires explicit opt-in even for older stored settings", () => {
  for (const raw of [null, "not-json", "{}", '{"autoRewriteDelayMs":3000}', '{"autoRewriteEnabled":"yes"}']) {
    assert.equal(readFlowSettings({ getItem: () => raw }).autoRewriteEnabled, false);
  }
  const enabled = readFlowSettings({ getItem: () => '{"autoRewriteEnabled":true,"autoRewriteDelayMs":1}' });
  assert.equal(enabled.autoRewriteEnabled, true);
  assert.equal(enabled.autoRewriteDelayMs, 500);
});

const now = Date.parse("2026-01-02T01:00:00Z");
const signed = {
  payload: { check_after: "2026-01-02T00:00:00Z", grace_until: "2026-01-15T00:00:00Z" },
  signature: "fixture"
};
const active = {
  status: "active", plan: "subscription", features: ["deepseek_proxy"], signed_entitlement: signed,
  grace_until: signed.payload.grace_until, error: null
};
const verified = token => token?.signature === signed.signature;

async function failureFrom(fetcher, current = active, at = now) {
  let failure;
  try {
    await postLicenseApi("https://licensing.example.org/check", { machine_id: "fixture" }, fetcher);
  } catch (error) {
    failure = error;
  }
  assert.ok(failure instanceof Error, "the failed request must reject");
  return failedLicenseRefresh(current, failure, verified, at);
}

for (const [status, body, expected, code] of [
  [403, { status: "revoked" }, "revoked", "revoked"],
  [403, { status: "expired" }, "expired", "expired"],
  [403, { error: "machine_not_activated" }, "needs_activation", "machine_not_activated"],
  [403, { error: "machine_limit_reached" }, "needs_activation", "machine_limit_reached"],
  [403, { status: "license_not_found" }, "needs_activation", "license_not_found"],
  [404, { error: "license_not_found" }, "needs_activation", "license_not_found"],
  [403, { status: "expired", error: "revoked" }, "revoked", "revoked"],
  [403, { status: "revoked", error: null }, "revoked", "revoked"],
  [403, { status: "not a safe reason" }, "error", "license_api_403"],
  [403, { error: "license_offline" }, "error", "license_offline"],
  [429, {}, "error", "license_api_429"],
  [302, {}, "error", "license_api_302"]
]) {
  test(`HTTP ${status} ${JSON.stringify(body)} invalidates cached entitlements even after restart`, async () => {
    for (const current of [active, { ...active, status: "grace", error: "license_offline" }]) {
      const state = await failureFrom(async () => Response.json(body, { status }), current);
      assert.equal(state.status, expected);
      assert.equal(state.error, code);
      assert.equal(state.signed_entitlement, null);
      assert.deepEqual(state.features, []);
      assert.equal(state.grace_until, null);
      const restored = normalizeStoredLicense(JSON.parse(JSON.stringify(state)), verified, now);
      assert.equal(restored.status, expected);
      assert.equal(canRefreshLicense(restored), false);
      assert.notEqual(restored.status, "grace");
    }
  });
}

test("only fetch failures, timeouts and server outages can enter verified, bounded grace", async () => {
  for (const fetcher of [
    async () => { throw new TypeError("fetch failed"); },
    async () => { throw new DOMException("Request timed out", "TimeoutError"); },
    async () => new Response("Unavailable", { status: 503 }),
    async () => Response.json({ error: "temporary_failure" }, { status: 500 })
  ]) {
    const state = await failureFrom(fetcher);
    assert.equal(state.status, "grace");
    assert.equal(normalizeStoredLicense(state, verified, now).status, "grace");
    assert.equal(normalizeStoredLicense(state, () => false, now).status, "needs_activation");
    assert.equal((await failureFrom(fetcher, { ...active, signed_entitlement: null })).status, "needs_activation");
    const deadline = Date.parse(signed.payload.grace_until);
    assert.equal((await failureFrom(fetcher, active, deadline)).error, "offline_grace_expired");
    assert.equal(normalizeStoredLicense(state, verified, deadline).status, "error");
    assert.equal((await failureFrom(fetcher, { status: "revoked" })).status, "revoked");
  }
});

test("unreadable responses, legacy error caches and local failures never grant offline use", async () => {
  for (const status of [200, 401, 403]) {
    const failed = await failureFrom(async () => new Response("not json", { status }));
    assert.equal(failed.status, "error");
    assert.equal(failed.signed_entitlement, null);
  }
  for (const error of ["license_api_403", "license_check_failed", "license_offline", "machine_not_activated"]) {
    const legacy = normalizeStoredLicense({ ...active, status: "error", error }, verified, now);
    assert.equal(legacy.signed_entitlement, null);
    assert.notEqual(legacy.status, "grace");
  }
  const due = normalizeStoredLicense(active, verified, now);
  assert.equal(due.status, "error");
  assert.equal(due.error, "license_refresh_due");
  assert.ok(canRefreshLicense(due));
  assert.equal(normalizeStoredLicense(active, verified, now - 7_200_000).status, "active");
  for (const error of [new Error("invalid_entitlement"), new TypeError("local error"), new Error("keychain_unavailable")]) {
    const state = failedLicenseRefresh(active, error, verified, now);
    assert.equal(state.signed_entitlement, null);
    assert.notEqual(state.status, "grace");
  }
});

test("license changes run serially even when an earlier activation fails", async () => {
  const change = serializeLicenseChanges();
  const events = [];
  const first = change(async () => {
    events.push("start");
    await new Promise(resolve => setImmediate(resolve));
    events.push("failed");
    throw new Error("failed");
  });
  const second = change(async () => events.push("refresh"));
  await assert.rejects(first);
  await second;
  assert.deepEqual(events, ["start", "failed", "refresh"]);
});

test("privileged IPC requires the intended live window and its main renderer frame", () => {
  const trusted = "nerva://renderer";
  const frame = { parent: null, detached: false, url: "nerva://renderer/settings" };
  const owner = { mainFrame: frame, isDestroyed: () => false };
  const event = { sender: owner, senderFrame: frame };
  assert.doesNotThrow(() => assertTrustedSender(event, owner, trusted));
  for (const wrongOwner of [undefined, { ...owner }, { ...owner, isDestroyed: () => true }]) {
    assert.throws(() => assertTrustedSender(event, wrongOwner, trusted), /untrusted_ipc_sender/);
  }
  for (const child of [null, { ...frame }, { ...frame, parent: frame }]) {
    assert.throws(() => assertTrustedSender({ ...event, senderFrame: child }, owner, trusted));
  }
  for (const other of [
    { ...frame, detached: true }, { ...frame, parent: frame },
    ...["https://renderer", "nerva://renderer.example", "nerva://renderer:1234",
      "nerva://user@renderer", "nerva://activate", "file:///settings", "about:blank"].map(url => ({ ...frame, url }))
  ]) {
    const sender = { ...owner, mainFrame: other };
    assert.throws(() => assertTrustedSender({ sender, senderFrame: other }, sender, trusted));
  }
});

test("machine migration retires only the matching plaintext after encrypted persistence", async t => {
  const file = path.join(fixture(t), "machine.json");
  fs.writeFileSync(file, JSON.stringify({ machine_id: "original" }));
  assert.equal(await migrateMachineId(file, null, async () => false), "original");
  assert.ok(fs.existsSync(file));
  assert.equal(await migrateMachineId(file, "different", async () => assert.fail()), "different");
  assert.ok(fs.existsSync(file));
  await migrateMachineId(file, null, async () => {
    fs.writeFileSync(file, JSON.stringify({ machine_id: "changed" }));
    return true;
  });
  assert.equal(JSON.parse(fs.readFileSync(file)).machine_id, "changed");
  assert.equal(await migrateMachineId(file, null, async id => {
    assert.ok(fs.existsSync(file));
    return id === "changed";
  }), "changed");
  assert.equal(fs.existsSync(file), false);
});

test("deep links provide only a single-use, expiring settings prefill", () => {
  const inbox = createActivationPrefill();
  const url = "nerva://activate?license_key=fixture";
  assert.equal(inbox.offer(url, now), true);
  for (const bad of [
    "https://activate?license_key=value", "nerva://activate.example?license_key=value",
    "nerva://name@activate?license_key=value", "nerva://activate:1234?license_key=value",
    "nerva://activate/path?license_key=value", "nerva://activate?license_key=%0Avalue",
    url + "&license_key=second", url + "a".repeat(513), "nerva://activate"
  ]) assert.equal(inbox.offer(bad, now), false);
  assert.equal(inbox.take(now), "fixture");
  assert.equal(inbox.take(now), null);
  inbox.offer(url, now);
  assert.equal(inbox.take(now + 300_000), null);
});
