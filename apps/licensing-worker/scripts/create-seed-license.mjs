import { spawnSync } from "node:child_process";
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const workerDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function loadDevVars() {
  const devVarsPath = resolve(workerDir, ".dev.vars");
  if (!existsSync(devVarsPath)) {
    return;
  }
  for (const line of readFileSync(devVarsPath, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) {
      continue;
    }
    const [rawKey, ...valueParts] = trimmed.split("=");
    const key = rawKey.trim();
    let value = valueParts.join("=").trim();
    if (value.length >= 2 && value[0] === value[value.length - 1] && ["\"", "'"].includes(value[0])) {
      value = value.slice(1, -1);
    }
    if (!process.env[key]) {
      process.env[key] = value;
    }
  }
}

function parseArgs(argv) {
  const values = new Map();
  const flags = new Set();
  for (let index = 0; index < argv.length; index += 1) {
    const item = argv[index];
    if (!item.startsWith("--")) {
      throw new Error(`Unexpected argument: ${item}`);
    }
    const [rawName, inlineValue] = item.slice(2).split("=", 2);
    if (["dry-run", "local", "remote", "help"].includes(rawName)) {
      flags.add(rawName);
      continue;
    }
    const value = inlineValue ?? argv[index + 1];
    if (!value || value.startsWith("--")) {
      throw new Error(`Missing value for --${rawName}`);
    }
    if (inlineValue === undefined) {
      index += 1;
    }
    values.set(rawName, value);
  }
  return { values, flags };
}

function usage() {
  return `Usage:
  npm run seed:license -- [options]

Options:
  --plan license|subscription     License plan. Default: license
  --expires-at ISO_DATE           Expiry. Default: +100 years
  --max-machines NUMBER           Machine activation limit. Default: 1
  --note TEXT                     Admin note. Default: seed license
  --customer-id ID                Optional customer id
  --license-key NERVA-...         Optional fixed key for recovery/testing
  --database NAME                 D1 database name. Default: nerva-input-licensing
  --local                         Write to local D1 instead of remote
  --remote                        Write to remote D1. Default
  --dry-run                       Print SQL and generated license without writing

Requires LICENSE_KEY_PEPPER in the environment or apps/licensing-worker/.dev.vars.
The raw key is not stored; D1 receives only license_key_hash.`;
}

function defaultExpiry() {
  const value = new Date();
  value.setFullYear(value.getFullYear() + 100);
  return value.toISOString();
}

function base64Url(bytes) {
  return bytes
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function randomLicenseKey() {
  return `NERVA-${base64Url(randomBytes(18)).toUpperCase()}`;
}

function hmacHex(secret, value) {
  return createHmac("sha256", secret).update(value).digest("hex");
}

function sqlString(value) {
  if (value === null || value === undefined || value === "") {
    return "NULL";
  }
  return `'${String(value).replace(/'/g, "''")}'`;
}

function sqlInteger(value) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 1) {
    throw new Error(`Invalid positive integer: ${value}`);
  }
  return String(Math.floor(parsed));
}

function buildInsertSql(input) {
  return [
    "INSERT INTO licenses",
    "(id, customer_id, license_key_hash, plan, status, max_machines, expires_at, created_at, revoked_at, stripe_subscription_id, stripe_checkout_session_id, note)",
    "VALUES",
    `(${[
      sqlString(input.licenseId),
      sqlString(input.customerId),
      sqlString(input.licenseKeyHash),
      sqlString(input.plan),
      "'active'",
      sqlInteger(input.maxMachines),
      sqlString(input.expiresAt),
      sqlString(input.createdAt),
      "NULL",
      "NULL",
      "NULL",
      sqlString(input.note)
    ].join(", ")});`
  ].join(" ");
}

function runWrangler(sql, options) {
  const tempFile = resolve(workerDir, `.seed-license-${Date.now()}.sql`);
  writeFileSync(tempFile, `${sql}\n`, { encoding: "utf8", mode: 0o600 });
  try {
    const args = ["wrangler", "d1", "execute", options.database, "--file", tempFile];
    args.push(options.local ? "--local" : "--remote");
    const result = spawnSync("npx", args, {
      cwd: workerDir,
      encoding: "utf8",
      shell: false,
      stdio: "pipe"
    });
    if (result.status !== 0) {
      process.stderr.write(result.stderr);
      process.stderr.write(result.stdout);
      process.exit(result.status ?? 1);
    }
    process.stdout.write(result.stdout);
  } finally {
    rmSync(tempFile, { force: true });
  }
}

loadDevVars();

const { values, flags } = parseArgs(process.argv.slice(2));
if (flags.has("help")) {
  console.log(usage());
  process.exit(0);
}

const pepper = process.env.LICENSE_KEY_PEPPER?.trim();
if (!pepper) {
  console.error("LICENSE_KEY_PEPPER is required. Put it in the environment or .dev.vars.");
  process.exit(1);
}

const plan = values.get("plan") ?? "license";
if (!["license", "subscription"].includes(plan)) {
  console.error("--plan must be license or subscription.");
  process.exit(1);
}

const licenseKey = values.get("license-key") ?? randomLicenseKey();
const createdAt = new Date().toISOString();
const license = {
  licenseId: randomUUID(),
  customerId: values.get("customer-id") ?? null,
  licenseKeyHash: hmacHex(pepper, `license:${licenseKey.trim()}`),
  plan,
  maxMachines: values.get("max-machines") ?? "1",
  expiresAt: values.get("expires-at") ?? defaultExpiry(),
  createdAt,
  note: values.get("note") ?? "seed license"
};
const sql = buildInsertSql(license);
const database = values.get("database") ?? "nerva-input-licensing";
const dryRun = flags.has("dry-run");
const local = flags.has("local") && !flags.has("remote");

if (dryRun) {
  console.log(sql);
} else {
  runWrangler(sql, { database, local });
}

console.log(dryRun ? "Seed license prepared. No database write was performed." : "Seed license created.");
console.log(`License ID: ${license.licenseId}`);
console.log(`License key: ${licenseKey}`);
console.log(`Plan: ${plan}`);
console.log(`Expires at: ${license.expiresAt}`);
console.log("The raw key is not stored. Store it in your password manager now.");
