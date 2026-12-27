import { readSecret } from "./private-files.mjs";

function parseArgs(argv) {
  const values = new Map();
  const flags = new Set();
  for (let index = 0; index < argv.length; index += 1) {
    const item = argv[index];
    if (!item.startsWith("--")) {
      throw new Error("Unexpected argument.");
    }
    const [name, inlineValue] = item.slice(2).split("=", 2);
    if (["help", "portal", "rewrite"].includes(name)) {
      flags.add(name);
      continue;
    }
    const value = inlineValue ?? argv[index + 1];
    if (!value || value.startsWith("--")) {
      throw new Error(`Missing value for --${name}`);
    }
    if (inlineValue === undefined) {
      index += 1;
    }
    values.set(name, value);
  }
  return { values, flags };
}

function usage() {
  return `Usage:
  npm run smoke:live -- --api-url https://license.example.com [options]

Options:
  --api-url URL              Licensing Worker URL. Defaults to NERVA_LICENSE_API_URL.
  --email EMAIL              If set, create a Stripe Checkout session.
  --success-url URL          Checkout success URL.
  --cancel-url URL           Checkout cancel URL.
  --license-key-file PATH    Read a dedicated test license from a private file.
  --machine-id ID            Machine id for activation. Default: nerva-smoke-fixed-machine.
  --portal                   Test Stripe Billing Portal for the activated license.
  --portal-return-url URL    Return URL used for the Billing Portal smoke.
  --rewrite                  If activation returns subscription entitlement, test DeepSeek proxy.
  --rewrite-text TEXT        Text used for the subscription rewrite smoke.

The activation smoke may consume a machine slot for a single-machine license.
Use a dedicated smoke license when testing activation against production.`;
}

async function requestJson(apiUrl, path, init = {}) {
  const response = await fetch(`${apiUrl}${path}`, {
    ...init,
    redirect: "error",
    signal: AbortSignal.timeout(15000),
    headers: {
      "Content-Type": "application/json",
      ...init.headers
    }
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(`${path} failed with ${response.status}`);
  }
  return payload;
}

function assertNoSecretShape(payload) {
  const serialized = JSON.stringify(payload);
  if (/sk_(live|test)_|whsec_|-----BEGIN PRIVATE KEY-----/.test(serialized)) {
    throw new Error("Health response appears to contain secret material.");
  }
}

async function smokeHealth(apiUrl) {
  const payload = await requestJson(apiUrl, "/health");
  assertNoSecretShape(payload);
  console.log("Health response received.");
  return payload;
}

async function smokeCheckout(apiUrl, values) {
  const email = values.get("email");
  if (!email) {
    return null;
  }
  const origin = new URL(apiUrl).origin;
  const payload = await requestJson(apiUrl, "/v1/billing/checkout", {
    method: "POST",
    body: JSON.stringify({
      email,
      success_url: values.get("success-url") ?? `${origin}/checkout/success`,
      cancel_url: values.get("cancel-url") ?? `${origin}/pricing`
    })
  });
  if (!payload.url) {
    throw new Error("Checkout smoke did not return a Stripe URL.");
  }
  console.log("Checkout URL received.");
  return payload;
}

async function smokeLicense(apiUrl, values) {
  const licenseKey = values.get("license-key");
  if (!licenseKey) {
    return null;
  }
  const machineId = values.get("machine-id") ?? "nerva-smoke-fixed-machine";
  const activation = await requestJson(apiUrl, "/v1/licenses/activate", {
    method: "POST",
    body: JSON.stringify({
      license_key: licenseKey,
      machine_id: machineId
    })
  });
  if (activation.status !== "active" || !activation.entitlement) {
    throw new Error("Activation smoke did not return an active entitlement.");
  }
  const check = await requestJson(apiUrl, "/v1/licenses/check", {
    method: "POST",
    body: JSON.stringify({
      license_key: licenseKey,
      machine_id: machineId
    })
  });
  if (check.status !== "active") {
    throw new Error("License check smoke did not return active.");
  }
  await requestJson(apiUrl, "/v1/usage", {
    method: "POST",
    body: JSON.stringify({
      license_key: licenseKey,
      machine_id: machineId,
      events: [
        {
          type: "smoke",
          status: 200,
          latency_ms: 1,
          token_count: 0
        }
      ]
    })
  });
  console.log("License activation and check accepted.");
  return { activation, machineId };
}

async function smokeRewrite(apiUrl, values, licenseSmoke) {
  if (!licenseSmoke) {
    return;
  }
  const entitlement = licenseSmoke.activation.entitlement;
  if (entitlement?.payload?.plan !== "subscription") {
    console.log("rewrite skipped: license is not a subscription");
    return;
  }
  const payload = await requestJson(apiUrl, "/v1/deepseek/rewrite", {
    method: "POST",
    body: JSON.stringify({
      entitlement,
      machine_id: licenseSmoke.machineId,
      text: values.get("rewrite-text") ?? "nihao world"
    })
  });
  if (typeof payload.text !== "string") {
    throw new Error("Rewrite smoke did not return text.");
  }
  console.log("rewrite", payload.text.length);
}

async function smokePortal(apiUrl, values, licenseSmoke) {
  if (!licenseSmoke) {
    throw new Error("Billing Portal smoke requires --license-key-file.");
  }
  const licenseKey = values.get("license-key");
  const origin = new URL(apiUrl).origin;
  const payload = await requestJson(apiUrl, "/v1/billing/portal", {
    method: "POST",
    body: JSON.stringify({
      license_key: licenseKey,
      machine_id: licenseSmoke.machineId,
      return_url: values.get("portal-return-url") ?? `${origin}/settings`
    })
  });
  if (!payload.url) {
    throw new Error("Billing Portal smoke did not return a Stripe URL.");
  }
  console.log("Billing Portal URL received.");
}

const { values, flags } = parseArgs(process.argv.slice(2));
if (flags.has("help")) {
  console.log(usage());
  process.exit(0);
}

const apiUrl = (values.get("api-url") ?? process.env.NERVA_LICENSE_API_URL ?? "").replace(/\/+$/g, "");
if (!apiUrl) {
  console.error("Missing --api-url or NERVA_LICENSE_API_URL.");
  process.exit(1);
}

if (values.has("license-key")) throw new Error("Use --license-key-file. Never pass secrets as arguments.");
if (values.has("license-key-file")) values.set("license-key", readSecret(values.get("license-key-file")));
if (!/^https:\/\/[a-zA-Z0-9.-]+(?::\d+)?$/.test(apiUrl)) throw new Error("Use an HTTPS origin.");
await smokeHealth(apiUrl);
await smokeCheckout(apiUrl, values);
const licenseSmoke = await smokeLicense(apiUrl, values);
if (flags.has("portal")) {
  await smokePortal(apiUrl, values, licenseSmoke);
}
if (flags.has("rewrite")) {
  await smokeRewrite(apiUrl, values, licenseSmoke);
}
console.log("Nerva licensing live smoke passed.");
