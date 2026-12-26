export type Plan = "license" | "subscription";
export type PaymentProvider = "wechat_manual" | "stripe";

export type Env = {
  DB: D1Database;
  PAYMENT_SCREENSHOTS?: R2Bucket;
  PAYMENT_PROVIDER?: PaymentProvider;
  STRIPE_SECRET_KEY?: string;
  STRIPE_WEBHOOK_SECRET?: string;
  DEEPSEEK_API_KEY?: string;
  RESEND_API_KEY?: string;
  LICENSE_KEY_PEPPER: string;
  ENTITLEMENT_PRIVATE_KEY: string;
  ADMIN_API_TOKEN?: string;
  ADMIN_EMAIL_ALLOWLIST?: string;
  CF_ACCESS_TEAM_DOMAIN?: string;
  CF_ACCESS_AUD?: string;
  STRIPE_PRICE_ID?: string;
  PUBLIC_CHECKOUT_ORIGINS?: string;
  WECHAT_QR_IMAGE_URL?: string;
  RESEND_FROM_EMAIL?: string;
  PUBLIC_APP_URL?: string;
  DEEPSEEK_BASE_URL?: string;
  DEEPSEEK_MODEL?: string;
  fetch?: typeof fetch;
};

type LicenseRow = {
  id: string;
  user_id: string | null;
  customer_id: string | null;
  license_key_hash: string;
  plan: Plan;
  status: "active" | "revoked" | "expired";
  max_machines: number;
  expires_at: string;
  created_at: string;
  revoked_at: string | null;
  stripe_subscription_id: string | null;
  stripe_checkout_session_id: string | null;
  note: string | null;
};

type CustomerRow = {
  id: string;
  email: string | null;
  stripe_customer_id: string | null;
  created_at: string;
};

type UserRow = {
  id: string;
  email: string;
  created_at: string;
  last_login_at: string | null;
};

type ActivationRow = {
  id: string;
  license_id: string;
  machine_hash: string;
  activated_at: string;
  last_seen_at: string;
};

type PaymentSubmissionRow = {
  id: string;
  user_id: string | null;
  email: string;
  contact: string | null;
  plan: Plan;
  amount: string | null;
  note: string | null;
  screenshot_key: string;
  screenshot_data_url: string | null;
  status: "pending" | "approved" | "rejected";
  license_id: string | null;
  created_at: string;
  reviewed_at: string | null;
  review_note: string | null;
};

export type EntitlementPayload = {
  license_id: string;
  plan: Plan;
  status: "active";
  features: string[];
  expires_at: string;
  machine_hash: string;
  activated_at: string;
  issued_at: string;
  check_after: string;
  grace_until: string;
  signature_version: "p256.v1";
};

export type SignedEntitlement = {
  payload: EntitlementPayload;
  signature: string;
};

type CreateSeedLicenseInput = {
  plan?: Plan;
  userId?: string | null;
  customerId?: string | null;
  note?: string | null;
  expiresAt?: string;
  maxMachines?: number;
  stripeSubscriptionId?: string | null;
  stripeCheckoutSessionId?: string | null;
  licenseKey?: string;
};

type AccessJwk = JsonWebKey & { kid?: string };

const encoder = new TextEncoder();
const entitlementAlgorithm = { name: "ECDSA", namedCurve: "P-256" } as const;

function allowBrowserOrigin(request: Request, env: Env) {
  const url = new URL(request.url);
  const origin = request.headers.get("Origin");
  if (!origin || origin === url.origin) return true;
  if (url.pathname === "/admin" || url.pathname.startsWith("/admin/") || url.pathname.startsWith("/v1/admin/")) {
    return false;
  }
  if (origin === "null") return false;
  return checkoutOriginAllowlist(env).has(origin) ||
    env.PUBLIC_APP_URL?.replace(/\/+$/, "") === origin;
}

function responseHeaders(response: Response, request: Request) {
  const headers = new Headers(response.headers);
  headers.set("Cache-Control", "no-store");
  headers.set("Referrer-Policy", "no-referrer");
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("X-Frame-Options", "DENY");
  headers.append("Vary", "Origin");
  const origin = request.headers.get("Origin");
  if (origin) {
    headers.set("Access-Control-Allow-Origin", origin);
    headers.set("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
    headers.set("Access-Control-Allow-Headers", "Content-Type, Authorization");
    headers.set("Access-Control-Allow-Credentials", "true");
    headers.set("Access-Control-Max-Age", "600");
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers
  });
}

function jsonResponse(payload: unknown, init: ResponseInit = {}) {
  return new Response(JSON.stringify(payload), {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...init.headers
    }
  });
}

function errorResponse(status: number, error: string, extra: Record<string, unknown> = {}) {
  return jsonResponse({ error, ...extra }, { status });
}

function nowIso() {
  return new Date().toISOString();
}

function addMs(date: Date, ms: number) {
  return new Date(date.getTime() + ms).toISOString();
}

function defaultExpiry() {
  const value = new Date();
  value.setFullYear(value.getFullYear() + 100);
  return value.toISOString();
}

function subscriptionFallbackExpiry() {
  return addMs(new Date(), 32 * 24 * 60 * 60 * 1000);
}

function base64Url(bytes: ArrayBuffer | Uint8Array) {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let binary = "";
  for (const byte of view) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function base64UrlToBytes(value: string) {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "=");
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

function base64UrlJson(value: string) {
  return JSON.parse(new TextDecoder().decode(base64UrlToBytes(value))) as Record<string, unknown>;
}

function randomToken(byteLength = 24) {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return base64Url(bytes);
}

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map(canonicalJson).join(",")}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) =>
    a.localeCompare(b)
  );
  return `{${entries
    .map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`)
    .join(",")}}`;
}

async function hmacHex(secret: string, value: string) {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const digest = await crypto.subtle.sign("HMAC", key, encoder.encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function hashLicenseKey(env: Env, licenseKey: string) {
  return hmacHex(env.LICENSE_KEY_PEPPER, `license:${licenseKey.trim()}`);
}

export async function hashMachineId(env: Env, machineId: string) {
  return hmacHex(env.LICENSE_KEY_PEPPER, `machine:${machineId.trim()}`);
}

async function checkoutSessionLicenseKey(env: Env, sessionId: string) {
  const digest = await hmacHex(env.LICENSE_KEY_PEPPER, `checkout:${sessionId.trim()}`);
  return `NERVA-${digest.slice(0, 24).toUpperCase()}`;
}

function normalizePlan(value: unknown): Plan {
  return value === "subscription" ? "subscription" : "license";
}

function paymentProvider(env: Env): PaymentProvider {
  return env.PAYMENT_PROVIDER === "stripe" ? "stripe" : "wechat_manual";
}

function isStripeMode(env: Env) {
  return paymentProvider(env) === "stripe";
}

function featuresForPlan(plan: Plan) {
  const base = ["rime", "local_flow", "byok_deepseek"];
  return plan === "subscription" ? [...base, "deepseek_proxy"] : base;
}

async function importPrivateKey(env: Env) {
  const value = env.ENTITLEMENT_PRIVATE_KEY.trim();
  if (value.startsWith("{")) {
    return crypto.subtle.importKey(
      "jwk",
      JSON.parse(value) as JsonWebKey,
      entitlementAlgorithm,
      false,
      ["sign"]
    );
  }

  const pem = value
    .replace(/-----BEGIN PRIVATE KEY-----/g, "")
    .replace(/-----END PRIVATE KEY-----/g, "")
    .replace(/\s/g, "");
  const binary = Uint8Array.from(atob(pem), (char) => char.charCodeAt(0));
  return crypto.subtle.importKey("pkcs8", binary, entitlementAlgorithm, false, ["sign"]);
}

async function importPublicKeyFromPrivateJwk(env: Env) {
  const value = env.ENTITLEMENT_PRIVATE_KEY.trim();
  if (!value.startsWith("{")) {
    return null;
  }
  const privateJwk = JSON.parse(value) as JsonWebKey;
  if (!privateJwk.x || !privateJwk.y) {
    return null;
  }
  return crypto.subtle.importKey(
    "jwk",
    {
      kty: privateJwk.kty,
      crv: privateJwk.crv,
      x: privateJwk.x,
      y: privateJwk.y,
      ext: true
    },
    entitlementAlgorithm,
    false,
    ["verify"]
  );
}

export async function createSignedEntitlement(
  env: Env,
  input: {
    licenseId: string;
    plan: Plan;
    machineHash: string;
    activatedAt: string;
    expiresAt: string;
  }
): Promise<SignedEntitlement> {
  const issuedAt = new Date();
  const payload: EntitlementPayload = {
    license_id: input.licenseId,
    plan: input.plan,
    status: "active",
    features: featuresForPlan(input.plan),
    expires_at: input.expiresAt,
    machine_hash: input.machineHash,
    activated_at: input.activatedAt,
    issued_at: issuedAt.toISOString(),
    check_after: addMs(issuedAt, 24 * 60 * 60 * 1000),
    grace_until: addMs(issuedAt, 14 * 24 * 60 * 60 * 1000),
    signature_version: "p256.v1"
  };
  const key = await importPrivateKey(env);
  const signature = await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    key,
    encoder.encode(canonicalJson(payload))
  );
  return { payload, signature: base64Url(signature) };
}

async function verifySignedEntitlement(env: Env, entitlement: SignedEntitlement) {
  if (entitlement.payload.signature_version !== "p256.v1") {
    return false;
  }
  const publicKey = await importPublicKeyFromPrivateJwk(env);
  if (!publicKey) {
    return false;
  }
  return crypto.subtle.verify(
    { name: "ECDSA", hash: "SHA-256" },
    publicKey,
    base64UrlToBytes(entitlement.signature),
    encoder.encode(canonicalJson(entitlement.payload))
  );
}

// Apply the cap before any JSON, text, webhook or multipart parser buffers
// input. Content-Length is only an early rejection hint, never a trust boundary.
async function boundedRequest(request: Request, env: Env): Promise<Request | Response> {
  if (request.method !== "POST") return request;
  const pathname = new URL(request.url).pathname;
  const limit = pathname === "/admin/session" ? 8192 :
    pathname === "/v1/payment-submissions" ? (env.PAYMENT_SCREENSHOTS ? 8 : 1) * 1024 * 1024 + 64 * 1024 :
    pathname === "/v1/stripe/webhook" ? 1024 * 1024 : 256 * 1024;
  const tooLarge = () => errorResponse(413, pathname === "/admin/session" ? "form_too_large" : "body_too_large");
  const declared = request.headers.get("Content-Length");
  if (declared !== null && !/^\d+$/.test(declared)) return errorResponse(400, "invalid_content_length");
  if (Number(declared) > limit) {
    void request.body?.cancel().catch(() => {});
    return tooLarge();
  }
  if (!request.body) return request;
  const reader = request.body.getReader();
  let bytes = new Uint8Array(8192);
  let size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value.byteLength > limit - size) {
        void reader.cancel().catch(() => {});
        return tooLarge();
      }
      if (size + value.byteLength > bytes.length) {
        const next = new Uint8Array(Math.min(limit, Math.max(bytes.length * 2, size + value.byteLength)));
        next.set(bytes);
        bytes = next;
      }
      bytes.set(value, size);
      size += value.byteLength;
    }
    // Preserve the exact webhook bytes and multipart boundary.
    return new Request(request, { body: bytes.subarray(0, size) });
  } catch {
    return errorResponse(400, "invalid_request_body");
  } finally {
    reader.releaseLock();
  }
}

async function readJson(request: Request) {
  const contentType = request.headers.get("Content-Type") ?? "";
  if (
    contentType.includes("application/x-www-form-urlencoded") ||
    contentType.includes("multipart/form-data")
  ) {
    try {
      const form = await request.formData();
      const body: Record<string, unknown> = {};
      form.forEach((value, key) => {
        body[key] = value;
      });
      return body;
    } catch {
      return null;
    }
  }

  try {
    return (await request.json()) as Record<string, unknown>;
  } catch {
    return null;
  }
}

async function findLicenseByKey(env: Env, licenseKey: string) {
  const licenseKeyHash = await hashLicenseKey(env, licenseKey);
  return env.DB.prepare("SELECT * FROM licenses WHERE license_key_hash = ?")
    .bind(licenseKeyHash)
    .first<LicenseRow>();
}

async function findLicenseById(env: Env, licenseId: string) {
  return env.DB.prepare("SELECT * FROM licenses WHERE id = ?").bind(licenseId).first<LicenseRow>();
}

async function findLicenseByCheckoutSession(env: Env, sessionId: string) {
  return env.DB.prepare("SELECT * FROM licenses WHERE stripe_checkout_session_id = ?")
    .bind(sessionId)
    .first<LicenseRow>();
}

function normalizeEmail(value: unknown) {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

function validEmail(value: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

async function authHash(env: Env, prefix: string, value: string) {
  return hmacHex(env.LICENSE_KEY_PEPPER, `${prefix}:${value.trim()}`);
}

async function findUserByEmail(env: Env, email: string) {
  return env.DB.prepare("SELECT * FROM users WHERE email = ?").bind(email).first<UserRow>();
}

async function findUserById(env: Env, userId: string) {
  return env.DB.prepare("SELECT * FROM users WHERE id = ?").bind(userId).first<UserRow>();
}

async function findOrCreateUser(env: Env, email: string) {
  const normalized = normalizeEmail(email);
  const existing = await findUserByEmail(env, normalized);
  if (existing) {
    return existing;
  }
  const timestamp = nowIso();
  const userId = crypto.randomUUID();
  await env.DB.prepare("INSERT INTO users (id, email, created_at, last_login_at) VALUES (?, ?, ?, ?)")
    .bind(userId, normalized, timestamp, null)
    .run();
  const user = await findUserById(env, userId);
  if (!user) {
    throw new Error("user_create_failed");
  }
  return user;
}

async function findOrCreateStripeCustomer(
  env: Env,
  stripeCustomerId: string | null,
  email: string
) {
  if (!stripeCustomerId) {
    return null;
  }
  const existing = await env.DB.prepare("SELECT * FROM customers WHERE stripe_customer_id = ?")
    .bind(stripeCustomerId)
    .first<CustomerRow>();
  if (existing) {
    return existing.id;
  }
  const customerId = crypto.randomUUID();
  await env.DB.prepare(
    "INSERT INTO customers (id, email, stripe_customer_id, created_at) VALUES (?, ?, ?, ?)"
  )
    .bind(customerId, email || null, stripeCustomerId, nowIso())
    .run();
  return customerId;
}

async function findCustomerById(env: Env, customerId: string | null) {
  if (!customerId) {
    return null;
  }
  return env.DB.prepare("SELECT * FROM customers WHERE id = ?")
    .bind(customerId)
    .first<CustomerRow>();
}

function inactiveLicenseResponse(license: LicenseRow) {
  if (license.status === "revoked") {
    return jsonResponse({ status: "revoked" }, { status: 403 });
  }
  if (license.status === "expired" || Date.parse(license.expires_at) <= Date.now()) {
    return jsonResponse({ status: "expired" }, { status: 403 });
  }
  return null;
}

async function getActivation(env: Env, licenseId: string, machineHash: string) {
  return env.DB.prepare(
    "SELECT * FROM activations WHERE license_id = ? AND machine_hash = ?"
  )
    .bind(licenseId, machineHash)
    .first<ActivationRow>();
}

async function activationCount(env: Env, licenseId: string) {
  const row = await env.DB.prepare(
    "SELECT COUNT(*) AS count FROM activations WHERE license_id = ?"
  )
    .bind(licenseId)
    .first<{ count: number }>();
  return Number(row?.count ?? 0);
}

async function touchActivation(env: Env, activationId: string) {
  await env.DB.prepare("UPDATE activations SET last_seen_at = ? WHERE id = ?")
    .bind(nowIso(), activationId)
    .run();
}

async function activateLicense(env: Env, request: Request) {
  const body = await readJson(request);
  const licenseKey = typeof body?.license_key === "string" ? body.license_key : "";
  const machineId = typeof body?.machine_id === "string" ? body.machine_id : "";
  if (!licenseKey || !machineId) {
    return errorResponse(400, "missing_license_key_or_machine_id");
  }

  const license = await findLicenseByKey(env, licenseKey);
  if (!license) {
    return errorResponse(404, "license_not_found");
  }
  const inactive = inactiveLicenseResponse(license);
  if (inactive) {
    return inactive;
  }

  const machineHash = await hashMachineId(env, machineId);
  let activation = await getActivation(env, license.id, machineHash);
  if (!activation) {
    const count = await activationCount(env, license.id);
    if (count >= license.max_machines) {
      return errorResponse(403, "machine_limit_reached");
    }
    const activationId = crypto.randomUUID();
    const timestamp = nowIso();
    await env.DB.prepare(
      "INSERT INTO activations (id, license_id, machine_hash, activated_at, last_seen_at) VALUES (?, ?, ?, ?, ?)"
    )
      .bind(activationId, license.id, machineHash, timestamp, timestamp)
      .run();
    activation = {
      id: activationId,
      license_id: license.id,
      machine_hash: machineHash,
      activated_at: timestamp,
      last_seen_at: timestamp
    };
  } else {
    await touchActivation(env, activation.id);
  }

  const entitlement = await createSignedEntitlement(env, {
    licenseId: license.id,
    plan: license.plan,
    machineHash,
    activatedAt: activation.activated_at,
    expiresAt: license.expires_at
  });

  return jsonResponse({
    status: "active",
    entitlement,
    license_suffix: licenseKey.slice(-6).toUpperCase()
  });
}

async function checkLicense(env: Env, request: Request) {
  const body = await readJson(request);
  const licenseKey = typeof body?.license_key === "string" ? body.license_key : "";
  const machineId = typeof body?.machine_id === "string" ? body.machine_id : "";
  if (!licenseKey || !machineId) {
    return errorResponse(400, "missing_license_key_or_machine_id");
  }

  const license = await findLicenseByKey(env, licenseKey);
  if (!license) {
    return errorResponse(404, "license_not_found");
  }
  const inactive = inactiveLicenseResponse(license);
  if (inactive) {
    return inactive;
  }

  const machineHash = await hashMachineId(env, machineId);
  const activation = await getActivation(env, license.id, machineHash);
  if (!activation) {
    return errorResponse(403, "machine_not_activated");
  }
  await touchActivation(env, activation.id);

  const entitlement = await createSignedEntitlement(env, {
    licenseId: license.id,
    plan: license.plan,
    machineHash,
    activatedAt: activation.activated_at,
    expiresAt: license.expires_at
  });

  return jsonResponse({ status: "active", entitlement });
}

export async function createSeedLicense(env: Env, input: CreateSeedLicenseInput = {}) {
  const licenseId = crypto.randomUUID();
  const licenseKey = input.licenseKey ?? `NERVA-${randomToken(18).toUpperCase()}`;
  const createdAt = nowIso();
  const expiresAt = input.expiresAt ?? defaultExpiry();
  await env.DB.prepare(
    [
      "INSERT INTO licenses",
      "(id, user_id, customer_id, license_key_hash, plan, status, max_machines, expires_at, created_at, revoked_at, stripe_subscription_id, stripe_checkout_session_id, note)",
      "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
    ].join(" ")
  )
    .bind(
      licenseId,
      input.userId ?? null,
      input.customerId ?? null,
      await hashLicenseKey(env, licenseKey),
      input.plan ?? "license",
      "active",
      input.maxMachines ?? 1,
      expiresAt,
      createdAt,
      null,
      input.stripeSubscriptionId ?? null,
      input.stripeCheckoutSessionId ?? null,
      input.note ?? null
    )
    .run();

  return {
    licenseId,
    licenseKey,
    expiresAt
  };
}

function normalizeTeamDomain(value: string) {
  return value.trim().replace(/\/+$/g, "");
}

function tokenAudienceMatches(claim: unknown, expected: string) {
  if (typeof claim === "string") {
    return claim === expected;
  }
  return Array.isArray(claim) && claim.includes(expected);
}

async function accessJwtEmail(env: Env, request: Request) {
  const teamDomain = env.CF_ACCESS_TEAM_DOMAIN ? normalizeTeamDomain(env.CF_ACCESS_TEAM_DOMAIN) : "";
  const audience = env.CF_ACCESS_AUD?.trim() ?? "";
  if (!teamDomain || !audience) {
    return "";
  }

  const token = request.headers.get("Cf-Access-Jwt-Assertion") ?? "";
  const [headerPart, payloadPart, signaturePart] = token.split(".");
  if (!headerPart || !payloadPart || !signaturePart) {
    return "";
  }

  try {
    const header = base64UrlJson(headerPart);
    const payload = base64UrlJson(payloadPart);
    if (header.alg !== "RS256" || typeof header.kid !== "string") {
      return "";
    }
    const nowSeconds = Math.floor(Date.now() / 1000);
    if (payload.iss !== teamDomain) {
      return "";
    }
    if (!tokenAudienceMatches(payload.aud, audience)) {
      return "";
    }
    if (typeof payload.exp !== "number" || payload.exp <= nowSeconds) {
      return "";
    }
    if (typeof payload.nbf === "number" && payload.nbf > nowSeconds) {
      return "";
    }

    const fetcher = env.fetch ?? fetch;
    const certsResponse = await fetcher(`${teamDomain}/cdn-cgi/access/certs`);
    if (!certsResponse.ok) {
      return "";
    }
    const certs = await certsResponse.json() as { keys?: AccessJwk[] };
    const jwk = certs.keys?.find((key) => key.kid === header.kid);
    if (!jwk) {
      return "";
    }
    const publicKey = await crypto.subtle.importKey(
      "jwk",
      jwk,
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
      false,
      ["verify"]
    );
    const verified = await crypto.subtle.verify(
      "RSASSA-PKCS1-v1_5",
      publicKey,
      base64UrlToBytes(signaturePart),
      encoder.encode(`${headerPart}.${payloadPart}`)
    );
    return verified && typeof payload.email === "string" ? payload.email.toLowerCase() : "";
  } catch {
    return "";
  }
}

async function isAdmin(env: Env, request: Request) {
  if (await validAdminToken(env, adminBearer(request)) || await validAdminSession(env, request)) {
    return true;
  }
  const email = await accessJwtEmail(env, request);
  if (!email) {
    return false;
  }
  const allowlist = (
    env.ADMIN_EMAIL_ALLOWLIST?.split(",").map((value) => value.trim().toLowerCase()).filter(Boolean) ??
    []
  );
  return allowlist.length > 0 && allowlist.includes(email);
}

function adminBearer(request: Request) {
  return request.headers.get("Authorization")?.match(/^Bearer\s+(.+)$/i)?.[1]?.trim();
}

async function validAdminToken(env: Env, provided: string | undefined) {
  const expected = env.ADMIN_API_TOKEN?.trim();
  if (!expected || !provided) return false;
  // Compare fixed-size MACs. This ephemeral comparison key is independent of
  // both the session key and the durable identifiers used by the service.
  const key = await crypto.subtle.importKey(
    "raw", crypto.getRandomValues(new Uint8Array(32)),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]
  );
  const expectedMac = await crypto.subtle.sign("HMAC", key, encoder.encode(expected));
  const candidate = encoder.encode(provided);
  if ("timingSafeEqual" in crypto.subtle && typeof crypto.subtle.timingSafeEqual === "function") {
    const providedMac = await crypto.subtle.sign("HMAC", key, candidate);
    return crypto.subtle.timingSafeEqual(expectedMac, providedMac);
  }
  // Standard WebCrypto (including the Node test runner) has no Workers extension.
  return crypto.subtle.verify("HMAC", key, expectedMac, candidate);
}

function adminAuthFailure(env: Env, request: Request) {
  return errorResponse(env.ADMIN_API_TOKEN?.trim() && adminBearer(request) ? 403 : 401, "admin_required");
}

const adminCookie = "__Host-nerva_admin_session";
const adminLifetimeSeconds = 3600;

async function validAdminSession(env: Env, request: Request) {
  const secret = env.ADMIN_API_TOKEN?.trim();
  if (!secret) return false;
  const session = request.headers.get("Cookie")?.split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${adminCookie}=`))
    ?.slice(adminCookie.length + 1);
  if (!session || !/^\d{13}\.[A-Za-z0-9_-]{32}\.[a-f0-9]{64}$/.test(session)) return false;
  const [expiry, nonce, mac] = session.split(".");
  if (Number(expiry) <= Date.now()) return false;
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  const signature = Uint8Array.from(mac.match(/../g) ?? [], (hex) => Number.parseInt(hex, 16));
  return crypto.subtle.verify("HMAC", key, signature, encoder.encode(`nerva-admin:${expiry}:${nonce}`));
}

function adminHtmlHeaders(styleNonce?: string) {
  const styles = styleNonce ? `'nonce-${styleNonce}'` : "'none'";
  return {
    "Content-Type": "text/html; charset=utf-8",
    "Content-Security-Policy": `default-src 'none'; script-src 'none'; style-src ${styles}; img-src data:; form-action 'self'; base-uri 'none'; frame-ancestors 'none'`
  };
}

function adminLoginPage() {
  return new Response(`<!doctype html><html lang="en">
    <meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
    <title>Nerva Input Admin</title>
    <body><main><h1>Nerva Input Admin</h1>
    <form method="post" action="/admin/session">
      <label>Admin token <input name="token" type="password" autocomplete="current-password" required></label>
      <button type="submit">Sign in</button>
    </form></main></body></html>`,
    {status: 401, headers: adminHtmlHeaders()});
}

async function startAdminSession(env: Env, request: Request) {
  const url = new URL(request.url);
  if (url.protocol !== "https:" || request.headers.get("Origin") !== url.origin ||
      request.headers.get("Content-Type")?.split(";")[0] !== "application/x-www-form-urlencoded") {
    return errorResponse(403, "admin_required");
  }
  const secret = env.ADMIN_API_TOKEN?.trim();
  const form = new URLSearchParams(await request.text());
  if (!secret || !(await validAdminToken(env, form.get("token")?.trim()))) return errorResponse(403, "admin_required");
  const expiry = Date.now() + adminLifetimeSeconds * 1000;
  const nonce = randomToken(24);
  const mac = await hmacHex(secret, `nerva-admin:${expiry}:${nonce}`);
  return new Response(null, {status: 303, headers: {
    Location: "/admin",
    "Set-Cookie": `${adminCookie}=${expiry}.${nonce}.${mac}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=${adminLifetimeSeconds}`
  }});
}

function wantsHtml(request: Request) {
  return request.headers.get("Accept")?.includes("text/html") ?? false;
}

function positiveInteger(value: unknown, fallback: number) {
  const parsed =
    typeof value === "number"
      ? value
      : typeof value === "string" && value.trim()
        ? Number(value)
        : NaN;
  return Number.isFinite(parsed) ? Math.max(1, Math.floor(parsed)) : fallback;
}

function safeScreenshotFilename(value: string) {
  return value
    .trim()
    .replace(/[^A-Za-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80) || "payment-screenshot";
}

function bytesToBase64(bytes: ArrayBuffer) {
  const view = new Uint8Array(bytes);
  let binary = "";
  for (const byte of view) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary);
}

function appUrl(env: Env) {
  return (env.PUBLIC_APP_URL ?? "https://nerva.input").replace(/\/+$/g, "");
}

async function requestLogin(env: Env, request: Request) {
  const body = await readJson(request);
  const email = normalizeEmail(body?.email);
  if (!validEmail(email)) {
    return errorResponse(400, "invalid_email");
  }
  if (!env.RESEND_API_KEY || !env.RESEND_FROM_EMAIL) {
    return errorResponse(503, "email_not_configured");
  }
  const token = randomToken(32);
  const tokenHash = await authHash(env, "login", token);
  const timestamp = nowIso();
  await env.DB.prepare(
    "INSERT INTO email_login_tokens (id, email, token_hash, expires_at, used_at, created_at) VALUES (?, ?, ?, ?, ?, ?)"
  )
    .bind(crypto.randomUUID(), email, tokenHash, addMs(new Date(), 15 * 60 * 1000), null, timestamp)
    .run();

  const verifyUrl = `${appUrl(env)}/login/verify?token=${encodeURIComponent(token)}`;
  const fetcher = env.fetch ?? fetch;
  const response = await fetcher("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.RESEND_API_KEY}`,
      "Content-Type": "application/json",
      "User-Agent": "NervaInput/1.0"
    },
    body: JSON.stringify({
      from: env.RESEND_FROM_EMAIL,
      to: [email],
      subject: "Sign in to Nerva Input",
      html: `<p>Sign in to Nerva Input:</p><p><a href="${verifyUrl}">${verifyUrl}</a></p><p>This link expires in 15 minutes.</p>`,
      text: `Sign in to Nerva Input: ${verifyUrl}`
    })
  });
  if (!response.ok) {
    return errorResponse(502, "email_send_failed");
  }
  return jsonResponse({ status: "sent" });
}

function sessionCookie(value: string, maxAge: number) {
  return `nerva_session=${encodeURIComponent(value)}; Path=/; HttpOnly; Secure; SameSite=None; Max-Age=${maxAge}`;
}

function requestSessionToken(request: Request) {
  return request.headers
    .get("Cookie")
    ?.split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith("nerva_session="))
    ?.slice("nerva_session=".length);
}

async function currentUser(env: Env, request: Request) {
  const sessionToken = requestSessionToken(request);
  if (!sessionToken) {
    return null;
  }
  const sessionHash = await authHash(env, "session", decodeURIComponent(sessionToken));
  const row = await env.DB.prepare(
    "SELECT users.id, users.email, users.created_at, users.last_login_at FROM user_sessions JOIN users ON users.id = user_sessions.user_id WHERE user_sessions.session_hash = ? AND user_sessions.expires_at > ?"
  )
    .bind(sessionHash, nowIso())
    .first<UserRow>();
  return row;
}

async function verifyLogin(env: Env, request: Request) {
  const body = await readJson(request);
  const token = typeof body?.token === "string" ? body.token.trim() : "";
  if (!token) {
    return errorResponse(400, "missing_token");
  }
  const tokenHash = await authHash(env, "login", token);
  const login = await env.DB.prepare(
    "SELECT * FROM email_login_tokens WHERE token_hash = ? AND used_at IS NULL AND expires_at > ?"
  )
    .bind(tokenHash, nowIso())
    .first<{ id: string; email: string }>();
  if (!login) {
    return errorResponse(403, "invalid_or_expired_token");
  }
  const user = await findOrCreateUser(env, login.email);
  const timestamp = nowIso();
  await env.DB.prepare("UPDATE email_login_tokens SET used_at = ? WHERE id = ?")
    .bind(timestamp, login.id)
    .run();
  await env.DB.prepare("UPDATE users SET last_login_at = ? WHERE id = ?")
    .bind(timestamp, user.id)
    .run();

  const sessionToken = randomToken(32);
  await env.DB.prepare(
    "INSERT INTO user_sessions (id, user_id, session_hash, expires_at, created_at) VALUES (?, ?, ?, ?, ?)"
  )
    .bind(
      crypto.randomUUID(),
      user.id,
      await authHash(env, "session", sessionToken),
      addMs(new Date(), 30 * 24 * 60 * 60 * 1000),
      timestamp
    )
    .run();
  return jsonResponse(
    { user: { id: user.id, email: user.email } },
    { headers: { "Set-Cookie": sessionCookie(sessionToken, 30 * 24 * 60 * 60) } }
  );
}

async function accountLicenses(env: Env, request: Request) {
  const user = await currentUser(env, request);
  if (!user) {
    return errorResponse(401, "login_required");
  }
  const rows = await env.DB.prepare(
    "SELECT id, plan, status, max_machines, expires_at, created_at, revoked_at, stripe_subscription_id, stripe_checkout_session_id, note FROM licenses WHERE user_id = ? ORDER BY created_at DESC LIMIT 100"
  )
    .bind(user.id)
    .all<LicenseRow>();
  return jsonResponse({
    user: { id: user.id, email: user.email },
    licenses: rows.results ?? []
  });
}

async function assignLicenseUser(env: Env, request: Request) {
  if (!(await isAdmin(env, request))) {
    return adminAuthFailure(env, request);
  }
  const body = await readJson(request);
  const licenseId = typeof body?.license_id === "string" ? body.license_id : "";
  const email = normalizeEmail(body?.email);
  if (!licenseId || !validEmail(email)) {
    return errorResponse(400, "invalid_assignment");
  }
  const user = await findOrCreateUser(env, email);
  await env.DB.prepare("UPDATE licenses SET user_id = ? WHERE id = ?")
    .bind(user.id, licenseId)
    .run();
  return jsonResponse({ status: "assigned", user_id: user.id, license_id: licenseId });
}

async function createPaymentSubmission(env: Env, request: Request) {
  const form = await request.formData().catch(() => null);
  const email = String(form?.get("email") ?? "").trim();
  const contact = String(form?.get("contact") ?? "").trim();
  const plan = normalizePlan(form?.get("plan"));
  const rawPlan = String(form?.get("plan") ?? "").trim();
  const amount = String(form?.get("amount") ?? "").trim();
  const note = String(form?.get("note") ?? "").trim();
  const screenshot = form?.get("screenshot");
  if (
    !form ||
    !email ||
    !["license", "subscription"].includes(rawPlan) ||
    !(screenshot instanceof File) ||
    !screenshot.type.startsWith("image/") ||
    screenshot.size <= 0 ||
    screenshot.size > (env.PAYMENT_SCREENSHOTS ? 8 * 1024 * 1024 : 1024 * 1024)
  ) {
    return errorResponse(400, "invalid_payment_submission");
  }

  const id = crypto.randomUUID();
  const filename = safeScreenshotFilename(screenshot.name);
  const screenshotKey = `payment-submissions/${id}/${filename}`;
  const screenshotBytes = await screenshot.arrayBuffer();
  const screenshotDataUrl = env.PAYMENT_SCREENSHOTS
    ? null
    : `data:${screenshot.type};base64,${bytesToBase64(screenshotBytes)}`;
  if (env.PAYMENT_SCREENSHOTS) {
    await env.PAYMENT_SCREENSHOTS.put(screenshotKey, screenshotBytes, {
      httpMetadata: {
        contentType: screenshot.type
      }
    });
  }
  const timestamp = nowIso();
  const user = await currentUser(env, request);
  await env.DB.prepare(
    "INSERT INTO payment_submissions (id, user_id, email, contact, plan, amount, note, screenshot_key, screenshot_data_url, status, license_id, created_at, reviewed_at, review_note) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
  )
    .bind(
      id,
      user?.id ?? null,
      email,
      contact || null,
      plan,
      amount || null,
      note || null,
      screenshotKey,
      screenshotDataUrl,
      "pending",
      null,
      timestamp,
      null,
      null
    )
    .run();
  return jsonResponse({ id, status: "pending" });
}

async function listPaymentSubmissions(env: Env) {
  const rows = await env.DB.prepare(
    "SELECT id, user_id, email, contact, plan, amount, note, screenshot_key, screenshot_data_url, status, license_id, created_at, reviewed_at, review_note FROM payment_submissions ORDER BY created_at DESC LIMIT 100"
  ).all<PaymentSubmissionRow>();
  return rows.results ?? [];
}

async function findPaymentSubmission(env: Env, id: string) {
  return env.DB.prepare("SELECT * FROM payment_submissions WHERE id = ?")
    .bind(id)
    .first<PaymentSubmissionRow>();
}

async function approvePaymentSubmission(env: Env, request: Request, submissionId: string) {
  if (!(await isAdmin(env, request))) {
    return adminAuthFailure(env, request);
  }
  const submission = await findPaymentSubmission(env, submissionId);
  if (!submission) {
    return errorResponse(404, "payment_submission_not_found");
  }
  if (submission.status !== "pending") {
    return errorResponse(409, "payment_submission_already_reviewed");
  }
  const formBody = wantsHtml(request) ? await request.formData() : null;
  const body = formBody
    ? {
        max_machines: formBody.get("max_machines"),
        review_note: formBody.get("review_note")
      }
    : ((await readJson(request)) ?? {});
  const reviewNote = typeof body.review_note === "string" ? body.review_note : "";
  const maxMachines = positiveInteger(body.max_machines, 1);
  const user = submission.user_id
    ? await findUserById(env, submission.user_id)
    : await findOrCreateUser(env, submission.email);
  const seed = await createSeedLicense(env, {
    plan: submission.plan,
    userId: user?.id ?? null,
    note: `payment ${submission.email}${reviewNote ? ` - ${reviewNote}` : ""}`,
    expiresAt: defaultExpiry(),
    maxMachines
  });
  await env.DB.prepare(
    "UPDATE payment_submissions SET status = ?, user_id = ?, license_id = ?, reviewed_at = ?, review_note = ? WHERE id = ?"
  )
    .bind("approved", user?.id ?? null, seed.licenseId, nowIso(), reviewNote || null, submissionId)
    .run();

  if (wantsHtml(request)) {
    return adminResultPage(
      "Payment approved",
      `<p>Copy this license key now. The raw key is not stored and will not be shown again.</p>
       <p><code>${escapeHtml(seed.licenseKey)}</code></p>
       <p>Submission: <code>${escapeHtml(submission.id)}</code></p>
       <p>License ID: <code>${escapeHtml(seed.licenseId)}</code></p>
       <p>Buyer: ${escapeHtml(submission.email)}</p>
       <p>Review note: ${escapeHtml(reviewNote)}</p>`
    );
  }
  return jsonResponse({
    status: "approved",
    submission_id: submissionId,
    license_id: seed.licenseId,
    license_key: seed.licenseKey
  });
}

function adminResultPage(title: string, body: string) {
  const nonce = randomToken(18);
  return new Response(
    `<!doctype html>
      <html lang="en">
        <head>
          <meta charset="utf-8" />
          <meta name="viewport" content="width=device-width, initial-scale=1" />
          <title>${escapeHtml(title)}</title>
          <style nonce="${nonce}">
            body { background: #101014; color: #f5f5f5; font: 14px system-ui, sans-serif; margin: 32px; }
            section { border: 1px solid rgba(255,255,255,.14); border-radius: 8px; padding: 18px; max-width: 760px; }
            table { border-collapse: collapse; margin: 16px 0; width: 100%; }
            td, th { border-bottom: 1px solid rgba(255,255,255,.12); padding: 8px; text-align: left; vertical-align: top; }
            code { background: #1c1c22; border: 1px solid rgba(255,255,255,.16); border-radius: 6px; color: #bde7ff; display: inline-block; padding: 8px 10px; }
            a { color: #bde7ff; }
          </style>
        </head>
        <body>
          <section>
            <h1>${escapeHtml(title)}</h1>
            ${body}
            <p><a href="/admin">Back to admin</a></p>
          </section>
        </body>
      </html>`,
    { headers: adminHtmlHeaders(nonce) }
  );
}

async function createAdminLicense(env: Env, request: Request) {
  if (!(await isAdmin(env, request))) {
    return adminAuthFailure(env, request);
  }
  const body = (await readJson(request)) ?? {};
  const seed = await createSeedLicense(env, {
    plan: normalizePlan(body.plan),
    note: typeof body.note === "string" ? body.note : null,
    customerId: typeof body.customer_id === "string" ? body.customer_id : null,
    expiresAt: typeof body.expires_at === "string" ? body.expires_at : defaultExpiry(),
    maxMachines: positiveInteger(body.max_machines, 1)
  });
  if (wantsHtml(request)) {
    return adminResultPage(
      "Seed license created",
      `<p>Copy this license key now. The raw key is not stored and will not be shown again.</p>
       <p><code>${escapeHtml(seed.licenseKey)}</code></p>
       <p>License ID: <code>${escapeHtml(seed.licenseId)}</code></p>
       <p>Expires: ${escapeHtml(seed.expiresAt)}</p>
       <p>Note: ${escapeHtml(body.note ?? "")}</p>`
    );
  }
  return jsonResponse(seed);
}

async function revokeLicense(env: Env, request: Request, licenseId: string) {
  if (!(await isAdmin(env, request))) {
    return adminAuthFailure(env, request);
  }
  await env.DB.prepare("UPDATE licenses SET status = ?, revoked_at = ? WHERE id = ?")
    .bind("revoked", nowIso(), licenseId)
    .run();
  if (wantsHtml(request)) {
    return new Response(null, {
      status: 303,
      headers: { Location: new URL("/admin", request.url).toString() }
    });
  }
  return jsonResponse({ status: "revoked", license_id: licenseId });
}

async function releaseActivation(env: Env, request: Request, licenseId: string, activationId: string) {
  if (!(await isAdmin(env, request))) {
    return adminAuthFailure(env, request);
  }
  await env.DB.prepare("DELETE FROM activations WHERE license_id = ? AND id = ?")
    .bind(licenseId, activationId)
    .run();
  if (wantsHtml(request)) {
    return new Response(null, {
      status: 303,
      headers: { Location: new URL(`/v1/admin/licenses/${encodeURIComponent(licenseId)}`, request.url).toString() }
    });
  }
  return jsonResponse({ status: "released", license_id: licenseId, activation_id: activationId });
}

async function licenseDetails(env: Env, request: Request, licenseId: string) {
  if (!(await isAdmin(env, request))) {
    return adminAuthFailure(env, request);
  }
  const license = await findLicenseById(env, licenseId);
  if (!license) {
    return errorResponse(404, "license_not_found");
  }
  const customer = await findCustomerById(env, license.customer_id);
  const activations = await env.DB.prepare(
    "SELECT id, machine_hash, activated_at, last_seen_at FROM activations WHERE license_id = ?"
  )
    .bind(licenseId)
    .all<ActivationRow>();
  const usage = await env.DB.prepare(
    "SELECT event_type, status_code, latency_ms, token_count, error_code, created_at FROM usage_events WHERE license_id = ? ORDER BY created_at DESC LIMIT 100"
  )
    .bind(licenseId)
    .all();
  const activationRows = activations.results ?? [];
  const usageRows = usage.results ?? [];
  if (wantsHtml(request)) {
    const activationTable = activationRows
      .map(
        (activation) => `
          <tr>
            <td><code>${escapeHtml(activation.machine_hash)}</code></td>
            <td>${escapeHtml(activation.activated_at)}</td>
            <td>${escapeHtml(activation.last_seen_at)}</td>
            <td>
              <form method="post" action="/v1/admin/licenses/${encodeURIComponent(license.id)}/activations/${encodeURIComponent(activation.id)}/release">
                <button type="submit">Release machine</button>
              </form>
            </td>
          </tr>`
      )
      .join("");
    const usageTable = usageRows
      .map((event) => {
        const row = event as Record<string, unknown>;
        return `
          <tr>
            <td>${escapeHtml(row.event_type)}</td>
            <td>${escapeHtml(row.status_code)}</td>
            <td>${escapeHtml(row.latency_ms)}</td>
            <td>${escapeHtml(row.token_count)}</td>
            <td>${escapeHtml(row.error_code)}</td>
            <td>${escapeHtml(row.created_at)}</td>
          </tr>`;
      })
      .join("");
    return adminResultPage(
      "License detail",
      `<p>ID: <code>${escapeHtml(license.id)}</code></p>
       <p>Plan: ${escapeHtml(license.plan)} · Status: ${escapeHtml(license.status)} · Expires: ${escapeHtml(license.expires_at)}</p>
       <p>Customer: ${escapeHtml(customer?.email ?? "")} <code>${escapeHtml(customer?.stripe_customer_id ?? "")}</code></p>
       <p>Stripe subscription: <code>${escapeHtml(license.stripe_subscription_id ?? "")}</code></p>
       <p>Stripe checkout: <code>${escapeHtml(license.stripe_checkout_session_id ?? "")}</code></p>
       <p>Note: ${escapeHtml(license.note ?? "")}</p>
       <h2>Activations</h2>
       <table>
         <thead><tr><th>Machine hash</th><th>Activated</th><th>Last seen</th><th>Action</th></tr></thead>
         <tbody>${activationTable}</tbody>
       </table>
       <h2>Usage events</h2>
       <table>
         <thead><tr><th>Type</th><th>Status</th><th>Latency ms</th><th>Tokens</th><th>Error</th><th>Created</th></tr></thead>
         <tbody>${usageTable}</tbody>
       </table>`
    );
  }
  return jsonResponse({
    license: {
      id: license.id,
      plan: license.plan,
      status: license.status,
      expires_at: license.expires_at,
      max_machines: license.max_machines,
      note: license.note,
      stripe_subscription_id: license.stripe_subscription_id,
      stripe_checkout_session_id: license.stripe_checkout_session_id
    },
    customer: customer
      ? {
          id: customer.id,
          email: customer.email,
          stripe_customer_id: customer.stripe_customer_id
        }
      : null,
    activations: activationRows,
    usage_events: usageRows
  });
}

async function listAdminLicenses(env: Env) {
  const rows = await env.DB.prepare(
    "SELECT id, plan, status, max_machines, expires_at, created_at, revoked_at, stripe_subscription_id, stripe_checkout_session_id, note FROM licenses ORDER BY created_at DESC LIMIT 100"
  ).all<LicenseRow>();
  return rows.results ?? [];
}

function escapeHtml(value: unknown) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

async function renderAdminPage(env: Env, request: Request) {
  if (!(await isAdmin(env, request))) {
    if (env.ADMIN_API_TOKEN?.trim() && wantsHtml(request)) return adminLoginPage();
    return adminAuthFailure(env, request);
  }
  const licenses = await listAdminLicenses(env);
  const submissions = await listPaymentSubmissions(env);
  const rows = licenses
    .map(
      (license) => `
        <tr>
          <td><code>${escapeHtml(license.id)}</code></td>
          <td>${escapeHtml(license.plan)}</td>
          <td>${escapeHtml(license.status)}</td>
          <td>${escapeHtml(license.max_machines)}</td>
          <td>${escapeHtml(license.expires_at)}</td>
          <td>${escapeHtml(license.stripe_subscription_id ?? "")}</td>
          <td>${escapeHtml(license.note ?? "")}</td>
          <td>
            <a href="/v1/admin/licenses/${encodeURIComponent(license.id)}">Detail</a>
            <form method="post" action="/v1/admin/licenses/${encodeURIComponent(license.id)}/revoke">
              <button type="submit">Revoke</button>
            </form>
          </td>
        </tr>`
    )
    .join("");
  const submissionRows = submissions
    .map(
      (submission) => `
        <tr>
          <td><code>${escapeHtml(submission.id)}</code></td>
          <td>${escapeHtml(submission.status)}</td>
          <td>${escapeHtml(submission.plan)}</td>
          <td>${escapeHtml(submission.email)}</td>
          <td>${escapeHtml(submission.contact ?? "")}</td>
          <td>${escapeHtml(submission.amount ?? "")}</td>
          <td>${escapeHtml(submission.note ?? "")}</td>
          <td>
            ${
              submission.screenshot_data_url
                ? `<img alt="payment screenshot" src="${escapeHtml(submission.screenshot_data_url)}" class="screenshot" />`
                : `<code>${escapeHtml(submission.screenshot_key)}</code>`
            }
          </td>
          <td>${escapeHtml(submission.license_id ?? "")}</td>
          <td>
            ${
              submission.status === "pending"
                ? `<form method="post" action="/v1/admin/payment-submissions/${encodeURIComponent(submission.id)}/approve">
                    <input name="review_note" placeholder="review note" />
                    <input name="max_machines" placeholder="1" />
                    <button type="submit">Approve</button>
                  </form>`
                : ""
            }
          </td>
        </tr>`
    )
    .join("");
  const nonce = randomToken(18);
  const html = `<!doctype html>
    <html lang="en">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>Nerva Input Admin</title>
        <style nonce="${nonce}">
          body { background: #101014; color: #f5f5f5; font: 14px system-ui, sans-serif; margin: 32px; }
          h1 { font-size: 24px; }
          .screenshot { max-width: 180px; max-height: 180px; border-radius: 6px; }
          section { border: 1px solid rgba(255,255,255,.14); border-radius: 8px; padding: 18px; margin: 18px 0; }
          input, select, button { background: #1c1c22; color: #fff; border: 1px solid rgba(255,255,255,.18); border-radius: 6px; padding: 8px 10px; }
          table { width: 100%; border-collapse: collapse; }
          td, th { border-bottom: 1px solid rgba(255,255,255,.1); padding: 10px; text-align: left; vertical-align: top; }
          code { color: #bde7ff; }
        </style>
      </head>
      <body>
        <h1>Nerva Input Admin</h1>
        ${await validAdminSession(env, request) ? '<form method="post" action="/admin/logout"><button type="submit">Sign out</button></form>' : ""}
        <p>Usage events, activations and license status are visible here. Raw license keys and user input text are not stored.</p>
        <section>
          <h2>Payment submissions</h2>
          <table>
            <thead>
              <tr><th>ID</th><th>Status</th><th>Plan</th><th>Email</th><th>Contact</th><th>Amount</th><th>Note</th><th>Screenshot</th><th>License</th><th>Action</th></tr>
            </thead>
            <tbody>${submissionRows}</tbody>
          </table>
        </section>
        <section>
          <h2>Create seed license</h2>
          <form method="post" action="/v1/admin/licenses">
            <select name="plan"><option value="license">license</option><option value="subscription">subscription</option></select>
            <input name="expires_at" placeholder="2126-01-01T00:00:00.000Z" />
            <input name="note" placeholder="note" />
            <button type="submit">Create seed license</button>
          </form>
        </section>
        <section>
          <h2>Licenses</h2>
          <table>
            <thead>
              <tr><th>ID</th><th>Plan</th><th>Status</th><th>Machines</th><th>Expires</th><th>Subscription</th><th>Note</th><th>Action</th></tr>
            </thead>
            <tbody>${rows}</tbody>
          </table>
        </section>
        <section><h2>Usage events</h2><p>Open a license detail API route to inspect recent usage/error rows.</p></section>
      </body>
    </html>`;
  return new Response(html, { headers: adminHtmlHeaders(nonce) });
}

async function health(env: Env) {
  let d1Ready = false;
  try {
    await env.DB.prepare("SELECT COUNT(*) AS count FROM licenses").first();
    d1Ready = true;
  } catch {
    d1Ready = false;
  }

  const provider = paymentProvider(env);
  const stripeRequired = provider === "stripe";
  const checks = {
    payment_provider: provider,
    d1: d1Ready,
    stripe: stripeRequired ? Boolean(env.STRIPE_SECRET_KEY) : true,
    stripe_webhook: stripeRequired ? Boolean(env.STRIPE_WEBHOOK_SECRET) : true,
    deepseek: Boolean(env.DEEPSEEK_API_KEY),
    license_pepper: Boolean(env.LICENSE_KEY_PEPPER),
    entitlement_private_key: Boolean(env.ENTITLEMENT_PRIVATE_KEY),
    admin_access: Boolean(
      env.ADMIN_API_TOKEN ||
        (env.ADMIN_EMAIL_ALLOWLIST && env.CF_ACCESS_TEAM_DOMAIN && env.CF_ACCESS_AUD)
    ),
    stripe_price: stripeRequired ? Boolean(env.STRIPE_PRICE_ID) : true
  };
  const status = Object.entries(checks).every(([, value]) => value) ? "ok" : "degraded";
  return jsonResponse({
    status,
    service: "nerva-input-licensing",
    checks
  });
}

async function recordUsage(env: Env, request: Request) {
  const body = await readJson(request);
  const licenseKey = typeof body?.license_key === "string" ? body.license_key : "";
  const machineId = typeof body?.machine_id === "string" ? body.machine_id : "";
  const events = Array.isArray(body?.events) ? body.events : [];
  if (!licenseKey || !machineId || events.length === 0) {
    return errorResponse(400, "missing_usage_payload");
  }
  const license = await findLicenseByKey(env, licenseKey);
  if (!license) {
    return errorResponse(404, "license_not_found");
  }
  const machineHash = await hashMachineId(env, machineId);
  const activation = await getActivation(env, license.id, machineHash);
  const timestamp = nowIso();
  for (const event of events) {
    const item = event && typeof event === "object" ? event as Record<string, unknown> : {};
    await env.DB.prepare(
      [
        "INSERT INTO usage_events",
        "(id, license_id, activation_id, machine_hash, event_type, status_code, latency_ms, token_count, error_code, created_at)",
        "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
      ].join(" ")
    )
      .bind(
        crypto.randomUUID(),
        license.id,
        activation?.id ?? null,
        machineHash,
        typeof item.type === "string" ? item.type : "unknown",
        typeof item.status === "number" ? item.status : null,
        typeof item.latency_ms === "number" ? item.latency_ms : null,
        typeof item.token_count === "number" ? item.token_count : null,
        typeof item.error_code === "string" ? item.error_code : null,
        timestamp
      )
      .run();
  }
  return jsonResponse({ ok: true });
}

async function deepSeekRewrite(env: Env, request: Request) {
  const body = await readJson(request);
  const entitlement = body?.entitlement as SignedEntitlement | undefined;
  const text = typeof body?.text === "string" ? body.text : "";
  const machineId = typeof body?.machine_id === "string" ? body.machine_id : "";
  if (!entitlement || !text || !machineId) {
    return errorResponse(400, "missing_rewrite_payload");
  }
  const signatureOk = await verifySignedEntitlement(env, entitlement);
  if (!signatureOk) {
    return errorResponse(403, "invalid_entitlement");
  }
  const machineHash = await hashMachineId(env, machineId);
  if (entitlement.payload.machine_hash !== machineHash) {
    return errorResponse(403, "machine_mismatch");
  }
  if (entitlement.payload.plan !== "subscription") {
    return errorResponse(403, "subscription_required");
  }
  if (!entitlement.payload.features.includes("deepseek_proxy")) {
    return errorResponse(403, "feature_not_entitled");
  }
  const license = await findLicenseById(env, entitlement.payload.license_id);
  if (!license || inactiveLicenseResponse(license)) {
    return errorResponse(403, "license_inactive");
  }
  const activation = await getActivation(env, license.id, machineHash);
  if (!activation) {
    return errorResponse(403, "machine_not_activated");
  }
  if (!env.DEEPSEEK_API_KEY) {
    return errorResponse(503, "deepseek_not_configured");
  }

  const startedAt = Date.now();
  const fetcher = env.fetch ?? fetch;
  const upstream = await fetcher(`${env.DEEPSEEK_BASE_URL ?? "https://api.deepseek.com"}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${env.DEEPSEEK_API_KEY}`
    },
    body: JSON.stringify({
      model: env.DEEPSEEK_MODEL ?? "deepseek-v4-flash",
      messages: [
        {
          role: "system",
          content: "Rewrite bilingual Chinese/English text. Return only the best rewritten sentence."
        },
        { role: "user", content: text }
      ],
      temperature: 0.2
    })
  });
  const payload = await upstream.json() as {
    choices?: Array<{ message?: { content?: string } }>;
    usage?: { total_tokens?: number };
  };
  await env.DB.prepare(
    [
      "INSERT INTO usage_events",
      "(id, license_id, activation_id, machine_hash, event_type, status_code, latency_ms, token_count, error_code, created_at)",
      "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
    ].join(" ")
  )
    .bind(
      crypto.randomUUID(),
      license.id,
      activation.id,
      machineHash,
      upstream.ok ? "deepseek_rewrite" : "deepseek_error",
      upstream.status,
      Date.now() - startedAt,
      payload.usage?.total_tokens ?? null,
      upstream.ok ? null : "deepseek_upstream_error",
      nowIso()
    )
    .run();
  if (!upstream.ok) {
    return errorResponse(502, "deepseek_upstream_error");
  }
  return jsonResponse({ text: payload.choices?.[0]?.message?.content ?? "" });
}

function checkoutOriginAllowlist(env: Env) {
  return new Set(
    env.PUBLIC_CHECKOUT_ORIGINS?.split(",")
      .map((value) => value.trim().replace(/\/+$/g, ""))
      .filter(Boolean) ?? []
  );
}

function allowedCheckoutOrigin(env: Env, successUrl: string, cancelUrl: string) {
  try {
    const success = new URL(successUrl);
    const cancel = new URL(cancelUrl);
    if (!["https:", "http:"].includes(success.protocol) || success.origin !== cancel.origin) {
      return null;
    }
    return checkoutOriginAllowlist(env).has(success.origin) ? success.origin : null;
  } catch {
    return null;
  }
}

async function createCheckout(env: Env, request: Request) {
  if (!env.STRIPE_SECRET_KEY || !env.STRIPE_PRICE_ID) {
    return errorResponse(503, "stripe_not_configured");
  }

  const body = await readJson(request);
  const successUrl = typeof body?.success_url === "string" ? body.success_url : "";
  const cancelUrl = typeof body?.cancel_url === "string" ? body.cancel_url : "";
  const email = typeof body?.email === "string" ? body.email : "";
  if (!successUrl || !cancelUrl) {
    return errorResponse(400, "missing_checkout_urls");
  }
  const checkoutOrigin = allowedCheckoutOrigin(env, successUrl, cancelUrl);
  if (!checkoutOrigin) {
    return errorResponse(403, "checkout_origin_not_allowed");
  }

  const form = new URLSearchParams();
  const clientReferenceId = crypto.randomUUID();
  const checkoutSuccessUrl = `${checkoutOrigin}/checkout/success?session_id={CHECKOUT_SESSION_ID}`;
  form.set("mode", "subscription");
  form.set("client_reference_id", clientReferenceId);
  form.set("metadata[nerva_client_reference_id]", clientReferenceId);
  form.set("line_items[0][price]", env.STRIPE_PRICE_ID);
  form.set("line_items[0][quantity]", "1");
  form.set("success_url", checkoutSuccessUrl);
  form.set("cancel_url", cancelUrl);
  if (email) {
    form.set("customer_email", email);
  }

  const fetcher = env.fetch ?? fetch;
  const response = await fetcher("https://api.stripe.com/v1/checkout/sessions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`,
      "Content-Type": "application/x-www-form-urlencoded"
    },
    body: form.toString()
  });
  const payload = await response.json() as { id?: string; url?: string; error?: unknown };
  if (!response.ok || !payload.url || !payload.id) {
    return errorResponse(502, "stripe_checkout_failed");
  }
  return jsonResponse({ id: payload.id, url: payload.url });
}

async function createBillingPortal(env: Env, request: Request) {
  if (!env.STRIPE_SECRET_KEY) {
    return errorResponse(503, "stripe_not_configured");
  }

  const body = await readJson(request);
  const licenseKey = typeof body?.license_key === "string" ? body.license_key : "";
  const machineId = typeof body?.machine_id === "string" ? body.machine_id : "";
  const returnUrl = typeof body?.return_url === "string" ? body.return_url : "";
  if (!licenseKey || !machineId || !returnUrl) {
    return errorResponse(400, "missing_portal_fields");
  }

  const license = await findLicenseByKey(env, licenseKey);
  if (!license) {
    return errorResponse(404, "license_not_found");
  }
  const inactive = inactiveLicenseResponse(license);
  if (inactive) {
    return inactive;
  }
  if (license.plan !== "subscription") {
    return errorResponse(403, "subscription_required");
  }
  const customer = await findCustomerById(env, license.customer_id);
  if (!customer?.stripe_customer_id) {
    return errorResponse(409, "missing_stripe_customer");
  }
  const machineHash = await hashMachineId(env, machineId);
  const activation = await getActivation(env, license.id, machineHash);
  if (!activation) {
    return errorResponse(403, "machine_not_activated");
  }
  await touchActivation(env, activation.id);

  const form = new URLSearchParams();
  form.set("customer", customer.stripe_customer_id);
  form.set("return_url", returnUrl);
  const fetcher = env.fetch ?? fetch;
  const response = await fetcher("https://api.stripe.com/v1/billing_portal/sessions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`,
      "Content-Type": "application/x-www-form-urlencoded"
    },
    body: form.toString()
  });
  const payload = await response.json() as { id?: string; url?: string };
  if (!response.ok || !payload.id || !payload.url) {
    return errorResponse(502, "stripe_portal_failed");
  }
  return jsonResponse({ id: payload.id, url: payload.url });
}

type StripeCheckoutSession = {
  id?: string;
  customer?: string;
  subscription?: string | { id?: string; current_period_end?: number };
  customer_details?: { email?: string };
  customer_email?: string;
  metadata?: Record<string, string | null | undefined> | null;
  status?: string;
};

function stripeSessionSubscriptionId(session: StripeCheckoutSession) {
  if (typeof session.subscription === "string") {
    return session.subscription;
  }
  if (session.subscription && typeof session.subscription === "object") {
    return session.subscription.id ?? null;
  }
  return null;
}

function stripeSessionCurrentPeriodEnd(session: StripeCheckoutSession) {
  if (
    session.subscription &&
    typeof session.subscription === "object" &&
    typeof session.subscription.current_period_end === "number"
  ) {
    return new Date(session.subscription.current_period_end * 1000).toISOString();
  }
  return subscriptionFallbackExpiry();
}

function isNervaCheckoutSession(session: StripeCheckoutSession) {
  return Boolean(session.metadata?.nerva_client_reference_id);
}

async function fetchStripeCheckoutSession(env: Env, sessionId: string) {
  if (!env.STRIPE_SECRET_KEY) {
    throw new Error("stripe_not_configured");
  }
  const fetcher = env.fetch ?? fetch;
  const response = await fetcher(
    `https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(sessionId)}?expand[]=subscription`,
    {
      headers: {
        Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`
      }
    }
  );
  if (!response.ok) {
    throw new Error("stripe_session_lookup_failed");
  }
  return await response.json() as StripeCheckoutSession;
}

async function licenseForCheckoutSession(env: Env, session: StripeCheckoutSession) {
  const sessionId = session.id;
  if (!sessionId) {
    throw new Error("missing_checkout_session_id");
  }
  if (session.status !== "complete") {
    throw new Error("checkout_not_complete");
  }
  if (!isNervaCheckoutSession(session)) {
    throw new Error("checkout_not_nerva");
  }
  const subscriptionId = stripeSessionSubscriptionId(session);
  if (!subscriptionId) {
    throw new Error("missing_checkout_subscription");
  }
  const existing = await findLicenseByCheckoutSession(env, sessionId);
  const licenseKey = await checkoutSessionLicenseKey(env, sessionId);
  if (existing) {
    return { license: existing, licenseKey };
  }
  const customer = typeof session.customer === "string" ? session.customer : null;
  const email = session.customer_details?.email ?? session.customer_email ?? "";
  const customerId = await findOrCreateStripeCustomer(env, customer, email);
  const seed = await createSeedLicense(env, {
    plan: "subscription",
    customerId,
    note: email ? `stripe checkout ${email}` : "stripe checkout",
    expiresAt: stripeSessionCurrentPeriodEnd(session),
    stripeSubscriptionId: subscriptionId,
    stripeCheckoutSessionId: sessionId,
    licenseKey
  });
  const license = await findLicenseById(env, seed.licenseId);
  if (!license) {
    throw new Error("license_create_failed");
  }
  return { license, licenseKey };
}

async function checkoutSuccess(env: Env, request: Request) {
  const url = new URL(request.url);
  const sessionId = url.searchParams.get("session_id") ?? "";
  if (!sessionId) {
    return errorResponse(400, "missing_session_id");
  }
  try {
    const session = await fetchStripeCheckoutSession(env, sessionId);
    if (session.id !== sessionId) {
      return errorResponse(400, "session_mismatch");
    }
    const { license, licenseKey } = await licenseForCheckoutSession(env, session);
    return jsonResponse({
      license_id: license.id,
      license_key: licenseKey,
      plan: license.plan,
      status: license.status,
      expires_at: license.expires_at
    });
  } catch (error) {
    return errorResponse(502, error instanceof Error ? error.message : "checkout_success_failed");
  }
}

function parseStripeSignature(header: string) {
  return Object.fromEntries(
    header.split(",").map((part) => {
      const [key, ...value] = part.split("=");
      return [key.trim(), value.join("=").trim()];
    })
  );
}

async function verifyStripeWebhookSignature(env: Env, request: Request, payloadText: string) {
  if (!env.STRIPE_WEBHOOK_SECRET) {
    return true;
  }
  const header = request.headers.get("Stripe-Signature") ?? "";
  const parsed = parseStripeSignature(header);
  const timestamp = parsed.t;
  const signature = parsed.v1;
  if (!timestamp || !signature) {
    return false;
  }
  const timestampMs = Number(timestamp) * 1000;
  if (!Number.isFinite(timestampMs) || Math.abs(Date.now() - timestampMs) > 5 * 60 * 1000) {
    return false;
  }
  const expected = await hmacHex(
    env.STRIPE_WEBHOOK_SECRET,
    `${timestamp}.${payloadText}`
  );
  return expected === signature;
}

async function stripeWebhook(env: Env, request: Request) {
  const payloadText = await request.text();
  if (!(await verifyStripeWebhookSignature(env, request, payloadText))) {
    return errorResponse(401, "invalid_stripe_signature");
  }
  let event: Record<string, unknown> | null = null;
  try {
    event = JSON.parse(payloadText) as Record<string, unknown>;
  } catch {
    return errorResponse(400, "invalid_stripe_payload");
  }
  const eventId = typeof event?.id === "string" ? event.id : crypto.randomUUID();
  const existingEvent = await env.DB.prepare("SELECT id FROM stripe_events WHERE id = ?")
    .bind(eventId)
    .first<{ id: string }>();
  if (existingEvent) {
    return jsonResponse({ received: true, duplicate: true });
  }
  await env.DB.prepare(
    "INSERT OR IGNORE INTO stripe_events (id, type, payload_json, processed_at) VALUES (?, ?, ?, ?)"
  )
    .bind(eventId, typeof event?.type === "string" ? event.type : "unknown", JSON.stringify(event), nowIso())
    .run();
  const subscription = (
    event?.data &&
    typeof event.data === "object" &&
    "object" in event.data &&
    event.data.object &&
    typeof event.data.object === "object"
  )
    ? event.data.object as Record<string, unknown>
    : null;
  const subscriptionId = typeof subscription?.id === "string" ? subscription.id : "";
  const subscriptionStatus = typeof subscription?.status === "string" ? subscription.status : "";
  if (event?.type === "checkout.session.completed" && subscription?.id) {
    try {
      await licenseForCheckoutSession(env, subscription as StripeCheckoutSession);
    } catch (error) {
      return jsonResponse({
        received: true,
        skipped: error instanceof Error ? error.message : "checkout_webhook_skipped"
      });
    }
  }
  if (subscriptionId) {
    if (["active", "trialing"].includes(subscriptionStatus)) {
      const currentPeriodEnd =
        typeof subscription?.current_period_end === "number"
          ? new Date(subscription.current_period_end * 1000).toISOString()
          : defaultExpiry();
      await env.DB.prepare(
        "UPDATE licenses SET status = ?, expires_at = ? WHERE stripe_subscription_id = ?"
      )
        .bind("active", currentPeriodEnd, subscriptionId)
        .run();
    }
    if (["canceled", "unpaid", "incomplete_expired"].includes(subscriptionStatus)) {
      await env.DB.prepare(
        "UPDATE licenses SET status = ?, revoked_at = ? WHERE stripe_subscription_id = ?"
      )
        .bind("revoked", nowIso(), subscriptionId)
        .run();
    }
  }
  return jsonResponse({ received: true });
}

async function route(request: Request, env: Env) {
  const url = new URL(request.url);
  if (request.method === "GET" && url.pathname === "/health") {
    return health(env);
  }
  if (request.method === "POST" && url.pathname === "/admin/session") {
    return startAdminSession(env, request);
  }
  if (request.method === "POST" && url.pathname === "/admin/logout") {
    if (request.headers.get("Origin") !== url.origin) return errorResponse(403, "origin_denied");
    return new Response(null, {status: 303, headers: {
      Location: "/admin",
      "Set-Cookie": `${adminCookie}=; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=0`
    }});
  }
  if (request.method === "GET" && url.pathname === "/admin") {
    return renderAdminPage(env, request);
  }
  if (request.method === "POST" && url.pathname === "/v1/licenses/activate") {
    return activateLicense(env, request);
  }
  if (request.method === "POST" && url.pathname === "/v1/licenses/check") {
    return checkLicense(env, request);
  }
  if (request.method === "POST" && url.pathname === "/v1/auth/request-login") {
    return requestLogin(env, request);
  }
  if (request.method === "POST" && url.pathname === "/v1/auth/verify") {
    return verifyLogin(env, request);
  }
  if (request.method === "GET" && url.pathname === "/v1/account/licenses") {
    return accountLicenses(env, request);
  }
  if (request.method === "POST" && url.pathname === "/v1/usage") {
    return recordUsage(env, request);
  }
  if (request.method === "POST" && url.pathname === "/v1/payment-submissions") {
    return createPaymentSubmission(env, request);
  }
  if (request.method === "POST" && url.pathname === "/v1/deepseek/rewrite") {
    return deepSeekRewrite(env, request);
  }
  if (request.method === "POST" && url.pathname === "/v1/billing/checkout") {
    return createCheckout(env, request);
  }
  if (request.method === "POST" && url.pathname === "/v1/billing/portal") {
    return createBillingPortal(env, request);
  }
  if (request.method === "GET" && url.pathname === "/v1/billing/checkout-success") {
    return checkoutSuccess(env, request);
  }
  if (request.method === "POST" && url.pathname === "/v1/stripe/webhook") {
    return stripeWebhook(env, request);
  }
  if (request.method === "POST" && url.pathname === "/v1/admin/licenses") {
    return createAdminLicense(env, request);
  }
  if (request.method === "POST" && url.pathname === "/v1/admin/licenses/assign-user") {
    return assignLicenseUser(env, request);
  }
  const approveSubmissionMatch = url.pathname.match(/^\/v1\/admin\/payment-submissions\/([^/]+)\/approve$/);
  if (request.method === "POST" && approveSubmissionMatch) {
    return approvePaymentSubmission(env, request, approveSubmissionMatch[1]);
  }
  const revokeMatch = url.pathname.match(/^\/v1\/admin\/licenses\/([^/]+)\/revoke$/);
  if (request.method === "POST" && revokeMatch) {
    return revokeLicense(env, request, revokeMatch[1]);
  }
  const releaseActivationMatch = url.pathname.match(
    /^\/v1\/admin\/licenses\/([^/]+)\/activations\/([^/]+)\/release$/
  );
  if (request.method === "POST" && releaseActivationMatch) {
    return releaseActivation(env, request, releaseActivationMatch[1], releaseActivationMatch[2]);
  }
  const detailsMatch = url.pathname.match(/^\/v1\/admin\/licenses\/([^/]+)$/);
  if (request.method === "GET" && detailsMatch) {
    return licenseDetails(env, request, detailsMatch[1]);
  }
  return errorResponse(404, "not_found");
}

export default {
  async fetch(request: Request, env: Env) {
    if (!allowBrowserOrigin(request, env)) return errorResponse(403, "origin_denied");
    const input = await boundedRequest(request, env);
    const response = input instanceof Response ? input :
      request.method === "OPTIONS" ? new Response(null, { status: 204 }) : await route(input, env);
    return responseHeaders(response, request);
  }
};
