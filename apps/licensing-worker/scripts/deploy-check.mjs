import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const workerDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const config = process.env.NERVA_WRANGLER_CONFIG || resolve(workerDir, "wrangler.toml");
const wranglerToml = readFileSync(config, "utf8");
const failures = [];

const provider = (process.env.PAYMENT_PROVIDER?.trim() || tomlValue("PAYMENT_PROVIDER") || "wechat_manual");
const stripeMode = provider === "stripe";

const requiredVars = stripeMode
  ? [
      "PAYMENT_PROVIDER",
      "STRIPE_PRICE_ID",
      "PUBLIC_CHECKOUT_ORIGINS",
      "ADMIN_EMAIL_ALLOWLIST",
      "CF_ACCESS_TEAM_DOMAIN",
      "CF_ACCESS_AUD"
    ]
  : ["PAYMENT_PROVIDER", "PUBLIC_CHECKOUT_ORIGINS"];

const requiredSecrets = [
  "DEEPSEEK_API_KEY",
  "LICENSE_KEY_PEPPER",
  "ENTITLEMENT_PRIVATE_KEY",
  "ADMIN_API_TOKEN",
  ...(stripeMode ? ["STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET"] : [])
];

function tomlValue(name) {
  const match = wranglerToml.match(new RegExp(`^${name}\\s*=\\s*\"([^\"]*)\"`, "m"));
  return match?.[1]?.trim() ?? "";
}

function hasUsableValue(name) {
  const value = process.env[name]?.trim() || tomlValue(name);
  return Boolean(value) && !value.startsWith("replace-") && !value.includes("...");
}

if (!["wechat_manual", "stripe"].includes(provider)) {
  failures.push("PAYMENT_PROVIDER must be wechat_manual or stripe.");
}

function checkD1Binding() {
  const databaseId = tomlValue("database_id");
  if (!databaseId || databaseId === "replace-with-cloudflare-d1-database-id") {
    failures.push("wrangler.toml database_id is not configured.");
  }
  if (!wranglerToml.includes('binding = "DB"')) {
    failures.push('wrangler.toml must bind D1 as "DB".');
  }
}

function listRemoteSecrets() {
  const result = spawnSync(
    "npx",
    ["--no-install", "wrangler", "secret", "list", "--config", config, "--format", "json"],
    {
      cwd: workerDir,
      encoding: "utf8",
      shell: false
    }
  );
  if (result.status !== 0) {
    failures.push("Unable to run `wrangler secret list --format json`; run `wrangler login` and deploy the worker once.");
    return new Set();
  }
  try {
    const parsed = JSON.parse(result.stdout);
    return new Set(parsed.map((item) => item.name).filter(Boolean));
  } catch {
    failures.push("Unable to parse `wrangler secret list --format json` output.");
    return new Set();
  }
}

checkD1Binding();

for (const name of requiredVars) {
  if (!hasUsableValue(name)) {
    failures.push(`${name} is not configured in wrangler.toml or the environment.`);
  }
}

const remoteSecrets = process.argv.includes("--skip-remote-secrets")
  ? new Set()
  : listRemoteSecrets();

for (const name of requiredSecrets) {
  if (!process.env[name] && !remoteSecrets.has(name)) {
    failures.push(`${name} is not present in environment or Worker secrets.`);
  }
}

if (failures.length > 0) {
  console.error("Nerva licensing deploy preflight failed:");
  for (const failure of failures) {
    console.error(`- ${failure}`);
  }
  process.exit(1);
}

console.log("Nerva licensing deploy preflight passed.");
