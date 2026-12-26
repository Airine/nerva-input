import { spawnSync } from "node:child_process";
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { readSecret, writeSecret } from "./private-files.mjs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const workerDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function parseArgs(argv) {
  const values = new Map();
  const flags = new Set();
  for (let index = 0; index < argv.length; index += 1) {
    const item = argv[index];
    if (!item.startsWith("--")) {
      throw new Error("Unexpected argument.");
    }
    const [rawName, ...parts] = item.slice(2).split("=");
    const inlineValue = parts.length ? parts.join("=") : undefined;
    if (flags.has(rawName) || values.has(rawName)) throw new Error("Duplicate option.");
    if (["dry-run", "local", "remote", "help"].includes(rawName)) {
      if (inlineValue !== undefined) throw new Error("Flags do not take values.");
      flags.add(rawName);
      continue;
    }
    if (!["plan", "expires-at", "max-machines", "note", "customer-id", "license-key-file", "output", "database"].includes(rawName)) {
      throw new Error("Unknown option. See --help. Pass fixed keys via --license-key-file.");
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
  --license-key-file PATH         Optional fixed key in a private file outside the checkout
  --output PATH                   New private file for the generated key, outside the checkout
  --database NAME                 D1 database name. Default: nerva-input-licensing
  --local                         Write to local D1 instead of remote
  --remote                        Explicitly write to remote D1
  --dry-run                       Validate options without creating keys or writing to D1 (default)

Writes require LICENSE_KEY_PEPPER in the environment.
The raw key is not stored in D1. D1 receives only license_key_hash.`;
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
  if (!Number.isSafeInteger(parsed) || parsed < 1) {
    throw new Error("Expected a positive integer.");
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
  const directory = mkdtempSync(resolve(tmpdir(), "nerva-seed-"));
  const tempFile = resolve(directory, "statement.sql");
  try {
    writeFileSync(tempFile, `${sql}\n`, { encoding: "utf8", flag: "wx", mode: 0o600 });
    const args = ["--no-install", "wrangler", "d1", "execute", options.database, "--file", tempFile];
    if (process.env.NERVA_WRANGLER_CONFIG) args.push("--config", process.env.NERVA_WRANGLER_CONFIG);
    args.push(options.local ? "--local" : "--remote");
    const result = spawnSync("npx", args, {
      cwd: workerDir,
      encoding: "utf8",
      shell: false,
      stdio: "pipe"
    });
    if (result.status !== 0) {
      throw new Error("D1 write was not confirmed. Check the database before retrying.");
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

const { values, flags } = parseArgs(process.argv.slice(2));
if (flags.has("help")) {
  console.log(usage());
  process.exit(0);
}

const plan = values.get("plan") ?? "license";
if (!["license", "subscription"].includes(plan)) {
  console.error("--plan must be license or subscription.");
  process.exit(1);
}

if (values.has("license-key-file") && values.has("output")) throw new Error("Choose --license-key-file or --output.");
if (flags.has("local") && flags.has("remote")) throw new Error("Choose one D1 target.");
sqlInteger(values.get("max-machines") ?? "1");
const expiry = values.get("expires-at") ?? defaultExpiry();
if (!Number.isFinite(Date.parse(expiry))) throw new Error("Invalid expiry.");
if (flags.has("dry-run") || (!flags.has("remote") && !flags.has("local"))) {
  console.log("Seed options validated. No key or database operation was performed.");
  process.exit(0);
}
const pepper = process.env.LICENSE_KEY_PEPPER?.trim();
if (!pepper) throw new Error("LICENSE_KEY_PEPPER is required for a write.");
const source = values.get("license-key-file");
if (!source && !values.has("output")) throw new Error("Pass --output for a generated key.");
const licenseKey = source ? readSecret(source) : randomLicenseKey();
if (!source) writeSecret(values.get("output"), licenseKey);
const createdAt = new Date().toISOString();
const license = {
  licenseId: randomUUID(),
  customerId: values.get("customer-id") ?? null,
  licenseKeyHash: hmacHex(pepper, `license:${licenseKey.trim()}`),
  plan,
  maxMachines: values.get("max-machines") ?? "1",
  expiresAt: new Date(expiry).toISOString(),
  createdAt,
  note: values.get("note") ?? "seed license"
};
const sql = buildInsertSql(license);
const database = values.get("database") ?? "nerva-input-licensing";
runWrangler(sql, { database, local: flags.has("local") });
console.log("Seed license created. Keep the private key file in protected storage.");
