import { strict as assert } from "node:assert";
import { once } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { readFlowSettings } from "../src/features/flow/settings.ts";
import {
  checkedSettings, engineRequest, isHTTPS, isTrustedPage, launchEngine, parseReadyLine, writePrivateFile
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
