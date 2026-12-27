import { beforeEach, describe, expect, it, vi } from "vitest";
import worker, {
  createSeedLicense,
  createSignedEntitlement,
  hashMachineId,
  hashLicenseKey,
  type Env
} from "./index";
import { createTestEnv, readUsageEvents } from "./testSupport";

type TestAccessJwk = JsonWebKey & {
  kid?: string;
  alg?: string;
  use?: string;
};

async function postJson(env: Env, path: string, body: unknown, headers: Record<string, string> = {}) {
  return worker.fetch(
    new Request(`https://license.nerva.test${path}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...headers
      },
      body: JSON.stringify(body)
    }),
    env
  );
}

async function get(env: Env, path: string, headers: Record<string, string> = {}) {
  return worker.fetch(new Request(`https://license.nerva.test${path}`, { headers }), env);
}

async function postForm(env: Env, path: string, body: URLSearchParams, headers: Record<string, string> = {}) {
  return worker.fetch(
    new Request(`https://license.nerva.test${path}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        ...headers
      },
      body
    }),
    env
  );
}

async function json<T>(response: Response): Promise<T> {
  return (await response.json()) as T;
}

function testBase64Url(value: Uint8Array | string) {
  const bytes = typeof value === "string" ? new TextEncoder().encode(value) : value;
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

async function accessHeaders(env: Env, email = "admin@nerva.test") {
  env.CF_ACCESS_TEAM_DOMAIN = "https://nerva.cloudflareaccess.com";
  env.CF_ACCESS_AUD = "nerva-access-aud-test";
  const keyId = "access-test-key";
  const pair = await crypto.subtle.generateKey(
    { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
    true,
    ["sign", "verify"]
  );
  const publicJwk = await crypto.subtle.exportKey("jwk", pair.publicKey) as TestAccessJwk;
  publicJwk.kid = keyId;
  publicJwk.alg = "RS256";
  publicJwk.use = "sig";
  env.fetch = vi.fn(async () =>
    new Response(JSON.stringify({ keys: [publicJwk] }), {
      headers: { "Content-Type": "application/json" }
    })
  );
  const now = Math.floor(Date.now() / 1000);
  const header = testBase64Url(JSON.stringify({ alg: "RS256", typ: "JWT", kid: keyId }));
  const payload = testBase64Url(
    JSON.stringify({
      iss: env.CF_ACCESS_TEAM_DOMAIN,
      aud: env.CF_ACCESS_AUD,
      email,
      iat: now,
      exp: now + 3600
    })
  );
  const signature = new Uint8Array(
    await crypto.subtle.sign("RSASSA-PKCS1-v1_5", pair.privateKey, new TextEncoder().encode(`${header}.${payload}`))
  );
  return {
    "Cf-Access-Jwt-Assertion": `${header}.${payload}.${testBase64Url(signature)}`
  };
}

describe("license activation", () => {
  let env: Env;

  beforeEach(async () => {
    env = await createTestEnv();
  });

  it("activates a seed license for the first machine and returns a signed entitlement", async () => {
    const seed = await createSeedLicense(env, {
      plan: "license",
      note: "seed user",
      expiresAt: "2126-01-01T00:00:00.000Z"
    });

    const response = await postJson(env, "/v1/licenses/activate", {
      license_key: seed.licenseKey,
      machine_id: "macbook-pro-a"
    });
    const payload = await json<{
      status: string;
      entitlement: { payload: Record<string, unknown>; signature: string };
    }>(response);

    expect(response.status).toBe(200);
    expect(payload.status).toBe("active");
    expect(payload.entitlement.payload).toMatchObject({
      license_id: seed.licenseId,
      plan: "license",
      status: "active",
      machine_hash: await hashMachineId(env, "macbook-pro-a"),
      signature_version: "p256.v1"
    });
    expect(payload.entitlement.signature).toMatch(/^[A-Za-z0-9_-]+$/);
  });

  it("signs the machine activation date into activate and check entitlements", async () => {
    const seed = await createSeedLicense(env, {
      plan: "license",
      note: "activated at",
      expiresAt: "2126-01-01T00:00:00.000Z"
    });

    const activation = await postJson(env, "/v1/licenses/activate", {
      license_key: seed.licenseKey,
      machine_id: "macbook-pro-a"
    });
    const activationPayload = await json<{
      entitlement: { payload: { activated_at?: string } };
    }>(activation);

    const check = await postJson(env, "/v1/licenses/check", {
      license_key: seed.licenseKey,
      machine_id: "macbook-pro-a"
    });
    const checkPayload = await json<{
      entitlement: { payload: { activated_at?: string } };
    }>(check);

    expect(activation.status).toBe(200);
    expect(check.status).toBe(200);
    expect(activationPayload.entitlement.payload.activated_at).toMatch(
      /^\d{4}-\d{2}-\d{2}T/
    );
    expect(checkPayload.entitlement.payload.activated_at).toBe(
      activationPayload.entitlement.payload.activated_at
    );
  });

  it("rejects a second machine for a single-machine license", async () => {
    const seed = await createSeedLicense(env, {
      plan: "license",
      note: "seed user",
      expiresAt: "2126-01-01T00:00:00.000Z"
    });

    const first = await postJson(env, "/v1/licenses/activate", {
      license_key: seed.licenseKey,
      machine_id: "macbook-pro-a"
    });
    const second = await postJson(env, "/v1/licenses/activate", {
      license_key: seed.licenseKey,
      machine_id: "macbook-pro-b"
    });
    const payload = await json<{ error: string }>(second);

    expect(first.status).toBe(200);
    expect(second.status).toBe(403);
    expect(payload.error).toBe("machine_limit_reached");
  });

  it("marks a revoked license inactive on the next online check", async () => {
    const seed = await createSeedLicense(env, {
      plan: "license",
      note: "seed user",
      expiresAt: "2126-01-01T00:00:00.000Z"
    });
    await postJson(env, "/v1/licenses/activate", {
      license_key: seed.licenseKey,
      machine_id: "macbook-pro-a"
    });

    const revoke = await postJson(env, `/v1/admin/licenses/${seed.licenseId}/revoke`, {}, await accessHeaders(env));
    const check = await postJson(env, "/v1/licenses/check", {
      license_key: seed.licenseKey,
      machine_id: "macbook-pro-a"
    });
    const payload = await json<{ status: string; entitlement?: unknown }>(check);

    expect(revoke.status).toBe(200);
    expect(check.status).toBe(403);
    expect(payload.status).toBe("revoked");
    expect(payload.entitlement).toBeUndefined();
  });

  it("stores only a license key hash, never the raw key", async () => {
    const seed = await createSeedLicense(env, {
      plan: "license",
      note: "seed user",
      expiresAt: "2126-01-01T00:00:00.000Z"
    });
    const row = await env.DB.prepare("SELECT license_key_hash FROM licenses WHERE id = ?")
      .bind(seed.licenseId)
      .first<{ license_key_hash: string }>();

    expect(row?.license_key_hash).toBe(await hashLicenseKey(env, seed.licenseKey));
    expect(row?.license_key_hash).not.toContain(seed.licenseKey);
  });
});

describe("health", () => {
  let env: Env;

  beforeEach(async () => {
    env = await createTestEnv();
  });

  it("reports public readiness without leaking secret values", async () => {
    env.STRIPE_SECRET_KEY = "sk_live_secret_value";
    env.STRIPE_WEBHOOK_SECRET = "whsec_secret_value";
    env.STRIPE_PRICE_ID = "price_live_123";
    env.CF_ACCESS_TEAM_DOMAIN = "https://nerva.cloudflareaccess.com";
    env.CF_ACCESS_AUD = "access-aud-secret";

    const response = await get(env, "/health");
    const payload = await json<{
      status: string;
      checks: Record<string, boolean | string>;
    }>(response);
    const serialized = JSON.stringify(payload);

    expect(response.status).toBe(200);
    expect(payload.status).toBe("ok");
    expect(payload.checks).toMatchObject({
      d1: true,
      stripe: true,
      stripe_webhook: true,
      deepseek: true,
      license_pepper: true,
      entitlement_private_key: true,
      admin_access: true,
      stripe_price: true
    });
    expect(serialized).not.toContain("sk_live_secret_value");
    expect(serialized).not.toContain("whsec_secret_value");
    expect(serialized).not.toContain("access-aud-secret");
  });

  it("reports ok in WeChat manual mode without Stripe secrets", async () => {
    env.PAYMENT_PROVIDER = "wechat_manual";
    env.ADMIN_API_TOKEN = "admin-token";

    const response = await get(env, "/health");
    const payload = await json<{
      status: string;
      checks: Record<string, boolean | string>;
    }>(response);

    expect(response.status).toBe(200);
    expect(payload.status).toBe("ok");
    expect(payload.checks).toMatchObject({
      payment_provider: "wechat_manual",
      d1: true,
      stripe: true,
      stripe_webhook: true,
      deepseek: true,
      license_pepper: true,
      entitlement_private_key: true,
      admin_access: true,
      stripe_price: true
    });
  });
});

describe("usage and DeepSeek proxy", () => {
  let env: Env;

  beforeEach(async () => {
    env = await createTestEnv();
  });

  it("records usage metadata without persisted prompt text", async () => {
    const seed = await createSeedLicense(env, {
      plan: "license",
      note: "seed user",
      expiresAt: "2126-01-01T00:00:00.000Z"
    });

    const response = await postJson(env, "/v1/usage", {
      license_key: seed.licenseKey,
      machine_id: "macbook-pro-a",
      events: [
        {
          type: "rewrite_error",
          status: 429,
          latency_ms: 1200,
          token_count: 42,
          text: "用户输入原文不应该被保存"
        }
      ]
    });
    const events = await readUsageEvents(env);

    expect(response.status).toBe(200);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      event_type: "rewrite_error",
      status_code: 429,
      latency_ms: 1200,
      token_count: 42
    });
    expect(JSON.stringify(events[0])).not.toContain("用户输入原文");
  });

  it("allows DeepSeek proxy only for subscription entitlements", async () => {
    const licenseSeed = await createSeedLicense(env, {
      plan: "license",
      note: "byok",
      expiresAt: "2126-01-01T00:00:00.000Z"
    });
    const subscriptionSeed = await createSeedLicense(env, {
      plan: "subscription",
      note: "cloud proxy",
      expiresAt: "2126-01-01T00:00:00.000Z"
    });
    const licenseEntitlement = await createSignedEntitlement(env, {
      licenseId: licenseSeed.licenseId,
      plan: "license",
      machineHash: await hashMachineId(env, "macbook-pro-a"),
      activatedAt: "2026-01-01T00:00:00.000Z",
      expiresAt: "2126-01-01T00:00:00.000Z"
    });
    const subscriptionActivation = await postJson(env, "/v1/licenses/activate", {
      license_key: subscriptionSeed.licenseKey,
      machine_id: "macbook-pro-a"
    });
    const subscriptionActivationPayload = await json<{
      entitlement: { payload: Record<string, unknown>; signature: string };
    }>(subscriptionActivation);

    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({
          choices: [{ message: { content: "改写结果" } }],
          usage: { total_tokens: 123 }
        }),
        { headers: { "Content-Type": "application/json" } }
      )
    );
    env.fetch = fetchMock;

    const denied = await postJson(env, "/v1/deepseek/rewrite", {
      entitlement: licenseEntitlement,
      machine_id: "macbook-pro-a",
      text: "hello world"
    });
    const allowed = await postJson(env, "/v1/deepseek/rewrite", {
      entitlement: subscriptionActivationPayload.entitlement,
      machine_id: "macbook-pro-a",
      text: "hello world"
    });
    const payload = await json<{ text: string }>(allowed);

    expect(denied.status).toBe(403);
    expect(allowed.status).toBe(200);
    expect(payload.text).toBe("改写结果");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("ties DeepSeek proxy usage to the current machine activation", async () => {
    const seed = await createSeedLicense(env, {
      plan: "subscription",
      note: "cloud proxy activation",
      expiresAt: "2126-01-01T00:00:00.000Z"
    });
    const activation = await postJson(env, "/v1/licenses/activate", {
      license_key: seed.licenseKey,
      machine_id: "macbook-pro-a"
    });
    const activationPayload = await json<{
      entitlement: { payload: Record<string, unknown>; signature: string };
    }>(activation);
    const activationRow = await env.DB.prepare(
      "SELECT * FROM activations WHERE license_id = ? AND machine_hash = ?"
    )
      .bind(seed.licenseId, await hashMachineId(env, "macbook-pro-a"))
      .first<{ id: string }>();
    env.fetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          choices: [{ message: { content: "改写结果" } }],
          usage: { total_tokens: 123 }
        }),
        { headers: { "Content-Type": "application/json" } }
      )
    );

    const response = await postJson(env, "/v1/deepseek/rewrite", {
      entitlement: activationPayload.entitlement,
      machine_id: "macbook-pro-a",
      text: "hello world"
    });
    const events = await readUsageEvents(env);

    expect(response.status).toBe(200);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      event_type: "deepseek_rewrite",
      activation_id: activationRow?.id,
      machine_hash: await hashMachineId(env, "macbook-pro-a")
    });
  });
});

describe("Stripe billing", () => {
  let env: Env;

  beforeEach(async () => {
    env = await createTestEnv();
    env.STRIPE_SECRET_KEY = "sk_stripe_test";
    env.STRIPE_PRICE_ID = "price_subscription_monthly";
    env.PUBLIC_CHECKOUT_ORIGINS = "https://nerva.test,https://nerva.input";
  });

  it("creates a Stripe Checkout session for subscription billing", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ id: "cs_test_123", url: "https://checkout.stripe.test/session" }), {
        headers: { "Content-Type": "application/json" }
      })
    );
    env.fetch = fetchMock;

    const response = await postJson(env, "/v1/billing/checkout", {
      email: "seed@nerva.test",
      success_url: "https://nerva.test/success",
      cancel_url: "https://nerva.test/pricing"
    });
    const payload = await json<{ id: string; url: string }>(response);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];

    expect(response.status).toBe(200);
    expect(payload).toEqual({ id: "cs_test_123", url: "https://checkout.stripe.test/session" });
    expect(url).toBe("https://api.stripe.com/v1/checkout/sessions");
    expect(init?.headers).toMatchObject({
      Authorization: "Bearer sk_stripe_test",
      "Content-Type": "application/x-www-form-urlencoded"
    });
    expect(String(init?.body)).toContain("mode=subscription");
    expect(String(init?.body)).toContain("line_items%5B0%5D%5Bprice%5D=price_subscription_monthly");
    expect(String(init?.body)).toContain("client_reference_id=");
    expect(String(init?.body)).toContain("checkout%2Fsuccess%3Fsession_id%3D%7BCHECKOUT_SESSION_ID%7D");
  });

  it("rejects checkout URLs outside the public checkout origin allowlist", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ id: "cs_should_not_create", url: "https://checkout.stripe.test/session" }), {
        headers: { "Content-Type": "application/json" }
      })
    );
    env.fetch = fetchMock;

    const unlisted = await postJson(env, "/v1/billing/checkout", {
      email: "attacker@example.com",
      success_url: "https://evil.example/checkout/success",
      cancel_url: "https://evil.example/pricing"
    });
    const mismatched = await postJson(env, "/v1/billing/checkout", {
      email: "seed@nerva.test",
      success_url: "https://nerva.test/checkout/success",
      cancel_url: "https://evil.example/pricing"
    });
    const unlistedPayload = await json<{ error: string }>(unlisted);
    const mismatchedPayload = await json<{ error: string }>(mismatched);

    expect(unlisted.status).toBe(403);
    expect(unlistedPayload.error).toBe("checkout_origin_not_allowed");
    expect(mismatched.status).toBe(403);
    expect(mismatchedPayload.error).toBe("checkout_origin_not_allowed");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("redeems a checkout session into a deterministic subscription license without storing the raw key", async () => {
    const sessionPayload = {
      id: "cs_test_123",
      customer: "cus_123",
      subscription: "sub_123",
      customer_details: { email: "paid@nerva.test" },
      metadata: { nerva_client_reference_id: "nerva-checkout-test" },
      status: "complete"
    };
    env.fetch = vi.fn(async () =>
      new Response(JSON.stringify(sessionPayload), {
        headers: { "Content-Type": "application/json" }
      })
    );

    const first = await get(env, "/v1/billing/checkout-success?session_id=cs_test_123");
    const second = await get(env, "/v1/billing/checkout-success?session_id=cs_test_123");
    const firstPayload = await json<{ license_key: string; license_id: string; plan: string }>(first);
    const secondPayload = await json<{ license_key: string; license_id: string; plan: string }>(second);
    const stored = await env.DB.prepare(
      "SELECT customer_id, license_key_hash, stripe_checkout_session_id, stripe_subscription_id FROM licenses WHERE id = ?"
    )
      .bind(firstPayload.license_id)
      .first<{
        customer_id: string;
        license_key_hash: string;
        stripe_checkout_session_id: string;
        stripe_subscription_id: string;
      }>();
    const customer = await env.DB.prepare("SELECT * FROM customers WHERE stripe_customer_id = ?")
      .bind("cus_123")
      .first<{
        id: string;
        email: string;
        stripe_customer_id: string;
      }>();
    const licenseCount = await env.DB.prepare("SELECT COUNT(*) AS count FROM licenses")
      .bind()
      .first<{ count: number }>();
    const detail = await get(env, `/v1/admin/licenses/${firstPayload.license_id}`, {
      Accept: "text/html",
      ...(await accessHeaders(env))
    });
    const detailHtml = await detail.text();

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(detail.status).toBe(200);
    expect(firstPayload.plan).toBe("subscription");
    expect(firstPayload.license_key).toMatch(/^NERVA-/);
    expect(secondPayload.license_key).toBe(firstPayload.license_key);
    expect(secondPayload.license_id).toBe(firstPayload.license_id);
    expect(stored?.license_key_hash).toBe(await hashLicenseKey(env, firstPayload.license_key));
    expect(stored?.license_key_hash).not.toContain(firstPayload.license_key);
    expect(stored?.stripe_checkout_session_id).toBe("cs_test_123");
    expect(stored?.stripe_subscription_id).toBe("sub_123");
    expect(stored?.customer_id).toBe(customer?.id);
    expect(stored?.customer_id).not.toBe("cus_123");
    expect(customer).toMatchObject({
      email: "paid@nerva.test",
      stripe_customer_id: "cus_123"
    });
    expect(detailHtml).toContain("paid@nerva.test");
    expect(detailHtml).toContain("cus_123");
    expect(detailHtml).toContain("sub_123");
    expect(licenseCount?.count).toBe(1);
  });

  it("uses Stripe subscription current_period_end as the checkout license expiry", async () => {
    env.fetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          id: "cs_test_period",
          customer: "cus_period",
          subscription: {
            id: "sub_period",
            current_period_end: 4922812800
          },
          customer_details: { email: "period@nerva.test" },
          metadata: { nerva_client_reference_id: "nerva-checkout-period" },
          status: "complete"
        }),
        { headers: { "Content-Type": "application/json" } }
      )
    );

    const response = await get(env, "/v1/billing/checkout-success?session_id=cs_test_period");
    const payload = await json<{ license_id: string; expires_at: string }>(response);
    const stored = await env.DB.prepare(
      "SELECT expires_at, stripe_subscription_id FROM licenses WHERE id = ?"
    )
      .bind(payload.license_id)
      .first<{ expires_at: string; stripe_subscription_id: string }>();

    expect(response.status).toBe(200);
    expect(payload.expires_at).toBe("2125-12-31T00:00:00.000Z");
    expect(stored?.expires_at).toBe("2125-12-31T00:00:00.000Z");
    expect(stored?.stripe_subscription_id).toBe("sub_period");
  });

  it("does not redeem an incomplete Stripe Checkout session into a license", async () => {
    env.fetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          id: "cs_test_incomplete",
          customer: "cus_incomplete",
          subscription: "sub_incomplete",
          customer_details: { email: "unpaid@nerva.test" },
          status: "open"
        }),
        { headers: { "Content-Type": "application/json" } }
      )
    );

    const response = await get(env, "/v1/billing/checkout-success?session_id=cs_test_incomplete");
    const payload = await json<{ error: string }>(response);
    const licenseCount = await env.DB.prepare("SELECT COUNT(*) AS count FROM licenses")
      .bind()
      .first<{ count: number }>();

    expect(response.status).toBe(502);
    expect(payload.error).toBe("checkout_not_complete");
    expect(licenseCount?.count).toBe(0);
  });

  it("does not redeem a complete Stripe session that was not created by Nerva checkout", async () => {
    env.fetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          id: "cs_test_foreign",
          customer: "cus_foreign",
          subscription: "sub_foreign",
          customer_details: { email: "foreign@nerva.test" },
          status: "complete"
        }),
        { headers: { "Content-Type": "application/json" } }
      )
    );

    const response = await get(env, "/v1/billing/checkout-success?session_id=cs_test_foreign");
    const payload = await json<{ error: string }>(response);
    const licenseCount = await env.DB.prepare("SELECT COUNT(*) AS count FROM licenses")
      .bind()
      .first<{ count: number }>();

    expect(response.status).toBe(502);
    expect(payload.error).toBe("checkout_not_nerva");
    expect(licenseCount?.count).toBe(0);
  });

  it("creates a Stripe Billing Portal session for an activated subscription license", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.startsWith("https://api.stripe.com/v1/checkout/sessions/")) {
        return new Response(
          JSON.stringify({
            id: "cs_test_portal",
            customer: "cus_portal",
            subscription: "sub_portal",
            customer_details: { email: "portal@nerva.test" },
            metadata: { nerva_client_reference_id: "nerva-checkout-portal" },
            status: "complete"
          }),
          { headers: { "Content-Type": "application/json" } }
        );
      }
      if (url === "https://api.stripe.com/v1/billing_portal/sessions") {
        expect(init?.headers).toMatchObject({
          Authorization: "Bearer sk_stripe_test",
          "Content-Type": "application/x-www-form-urlencoded"
        });
        expect(String(init?.body)).toContain("customer=cus_portal");
        expect(String(init?.body)).toContain("return_url=https%3A%2F%2Fnerva.test%2Fsettings");
        return new Response(
          JSON.stringify({ id: "bps_test_123", url: "https://billing.stripe.test/session" }),
          { headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response("not found", { status: 404 });
    });
    env.fetch = fetchMock;

    const checkout = await get(env, "/v1/billing/checkout-success?session_id=cs_test_portal");
    const checkoutPayload = await json<{ license_key: string }>(checkout);
    const activation = await postJson(env, "/v1/licenses/activate", {
      license_key: checkoutPayload.license_key,
      machine_id: "macbook-pro-a"
    });
    const portal = await postJson(env, "/v1/billing/portal", {
      license_key: checkoutPayload.license_key,
      machine_id: "macbook-pro-a",
      return_url: "https://nerva.test/settings"
    });
    const payload = await json<{ id: string; url: string }>(portal);

    expect(activation.status).toBe(200);
    expect(portal.status).toBe(200);
    expect(payload).toEqual({ id: "bps_test_123", url: "https://billing.stripe.test/session" });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("handles Stripe subscription webhooks idempotently and maps active/canceled status", async () => {
    const seed = await createSeedLicense(env, {
      plan: "subscription",
      note: "stripe",
      stripeSubscriptionId: "sub_123",
      expiresAt: "2126-01-01T00:00:00.000Z"
    });

    const active = await postJson(env, "/v1/stripe/webhook", {
      id: "evt_active",
      type: "customer.subscription.updated",
      data: {
        object: {
          id: "sub_123",
          status: "active",
          current_period_end: 4922812800
        }
      }
    });
    const canceled = await postJson(env, "/v1/stripe/webhook", {
      id: "evt_canceled",
      type: "customer.subscription.deleted",
      data: { object: { id: "sub_123", status: "canceled" } }
    });
    const canceledAgain = await postJson(env, "/v1/stripe/webhook", {
      id: "evt_canceled",
      type: "customer.subscription.deleted",
      data: { object: { id: "sub_123", status: "canceled" } }
    });
    const check = await postJson(env, "/v1/licenses/check", {
      license_key: seed.licenseKey,
      machine_id: "macbook-pro-a"
    });
    const eventCount = await env.DB.prepare("SELECT COUNT(*) AS count FROM stripe_events")
      .bind()
      .first<{ count: number }>();

    expect(active.status).toBe(200);
    expect(canceled.status).toBe(200);
    expect(canceledAgain.status).toBe(200);
    expect(eventCount?.count).toBe(2);
    expect(check.status).toBe(403);
  });

  it("ignores duplicate Stripe webhook event ids before applying subscription changes", async () => {
    const seed = await createSeedLicense(env, {
      plan: "subscription",
      note: "stripe duplicate",
      stripeSubscriptionId: "sub_duplicate",
      expiresAt: "2126-01-01T00:00:00.000Z"
    });

    const active = await postJson(env, "/v1/stripe/webhook", {
      id: "evt_duplicate",
      type: "customer.subscription.updated",
      data: {
        object: {
          id: "sub_duplicate",
          status: "active",
          current_period_end: 4922812800
        }
      }
    });
    const activation = await postJson(env, "/v1/licenses/activate", {
      license_key: seed.licenseKey,
      machine_id: "macbook-pro-a"
    });
    const duplicateCanceled = await postJson(env, "/v1/stripe/webhook", {
      id: "evt_duplicate",
      type: "customer.subscription.deleted",
      data: { object: { id: "sub_duplicate", status: "canceled" } }
    });
    const check = await postJson(env, "/v1/licenses/check", {
      license_key: seed.licenseKey,
      machine_id: "macbook-pro-a"
    });
    const eventCount = await env.DB.prepare("SELECT COUNT(*) AS count FROM stripe_events")
      .bind()
      .first<{ count: number }>();

    expect(active.status).toBe(200);
    expect(activation.status).toBe(200);
    expect(duplicateCanceled.status).toBe(200);
    expect(eventCount?.count).toBe(1);
    expect(check.status).toBe(200);
  });

  it("acknowledges non-Nerva checkout.completed webhooks without creating a license", async () => {
    const response = await postJson(env, "/v1/stripe/webhook", {
      id: "evt_foreign_checkout",
      type: "checkout.session.completed",
      data: {
        object: {
          id: "cs_foreign_checkout",
          customer: "cus_foreign_checkout",
          subscription: "sub_foreign_checkout",
          customer_details: { email: "foreign-checkout@nerva.test" },
          status: "complete"
        }
      }
    });
    const payload = await json<{ received: boolean; skipped?: string }>(response);
    const licenseCount = await env.DB.prepare("SELECT COUNT(*) AS count FROM licenses")
      .bind()
      .first<{ count: number }>();
    const eventCount = await env.DB.prepare("SELECT COUNT(*) AS count FROM stripe_events")
      .bind()
      .first<{ count: number }>();

    expect(response.status).toBe(200);
    expect(payload).toEqual({ received: true, skipped: "checkout_not_nerva" });
    expect(licenseCount?.count).toBe(0);
    expect(eventCount?.count).toBe(1);
  });

  it("verifies Stripe webhook signatures when the webhook secret is configured", async () => {
    env.STRIPE_WEBHOOK_SECRET = "whsec_test";
    const timestamp = Math.floor(Date.now() / 1000);
    const payload = JSON.stringify({
      id: "evt_signed",
      type: "customer.subscription.updated",
      data: { object: { id: "sub_signed", status: "active" } }
    });
    const key = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(env.STRIPE_WEBHOOK_SECRET),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"]
    );
    const signatureBytes = await crypto.subtle.sign(
      "HMAC",
      key,
      new TextEncoder().encode(`${timestamp}.${payload}`)
    );
    const signature = [...new Uint8Array(signatureBytes)]
      .map((byte) => byte.toString(16).padStart(2, "0"))
      .join("");

    const invalid = await worker.fetch(
      new Request("https://license.nerva.test/v1/stripe/webhook", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Stripe-Signature": `t=${timestamp},v1=bad`
        },
        body: payload
      }),
      env
    );
    const valid = await worker.fetch(
      new Request("https://license.nerva.test/v1/stripe/webhook", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Stripe-Signature": `t=${timestamp},v1=${signature}`
        },
        body: payload
      }),
      env
    );

    expect(invalid.status).toBe(401);
    expect(valid.status).toBe(200);
  });
});

describe("admin console", () => {
  let env: Env;

  beforeEach(async () => {
    env = await createTestEnv();
  });

  it("renders an Access-protected admin page with license management affordances", async () => {
    const seed = await createSeedLicense(env, {
      plan: "license",
      note: "seed admin visible",
      expiresAt: "2126-01-01T00:00:00.000Z"
    });

    const denied = await get(env, "/admin");
    const allowed = await get(env, "/admin", await accessHeaders(env));
    const html = await allowed.text();

    expect(denied.status).toBe(401);
    expect(allowed.status).toBe(200);
    expect(allowed.headers.get("Content-Type")).toContain("text/html");
    expect(html).toContain("Nerva Input Admin");
    expect(html).toContain("Create seed license");
    expect(html).toContain("Revoke");
    expect(html).toContain("Usage events");
    expect(html).toContain(seed.licenseId);
    expect(html).toContain(`/v1/admin/licenses/${seed.licenseId}`);
    expect(html).not.toContain(seed.licenseKey);
  });

  it("issues a one-hour HTTPS-only admin session without returning the API token", async () => {
    env.ADMIN_API_TOKEN = "admin-token";
    const login = await postForm(env, "/admin/session", new URLSearchParams({token: "admin-token"}),
      {Origin: "https://license.nerva.test"});
    const cookie = login.headers.get("Set-Cookie") ?? "";
    const headers = {Accept: "text/html", Cookie: cookie.split(";")[0] ?? ""};
    const follow = await get(env, "/admin", headers);
    expect(login.status).toBe(303);
    expect(login.headers.get("Location")).toBe("/admin");
    expect(login.headers.get("Cache-Control")).toBe("no-store");
    expect(cookie).toContain("__Host-nerva_admin_session=");
    expect(cookie).not.toContain("admin-token");
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("SameSite=Strict");
    expect(cookie).toContain("Max-Age=3600");
    expect(cookie).toContain("Secure");
    expect(follow.status).toBe(200);
    const page = await follow.text();
    expect(page).toContain("Nerva Input Admin");
    expect(page).toContain("/admin/logout");
    const logout = await postForm(env, "/admin/logout", new URLSearchParams(),
      {Origin: "https://license.nerva.test", Cookie: headers.Cookie});
    expect(logout.status).toBe(303);
    expect(logout.headers.get("Set-Cookie")).toContain("Max-Age=0");

    const time = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 3601_000);
    try {
      expect((await get(env, "/admin", headers)).status).toBe(401);
    } finally {
      time.mockRestore();
    }
  });

  it("uses a password form and never reads admin credentials from a URL", async () => {
    env.ADMIN_API_TOKEN = "admin-token";
    const login = await get(env, "/admin?token=admin-token", {Accept: "text/html"});
    expect(login.status).toBe(401);
    expect(login.headers.get("Set-Cookie")).toBeNull();
    expect(login.headers.get("Referrer-Policy")).toBe("no-referrer");
    expect(await login.text()).toContain('type="password"');
    const authorized = await get(env, "/admin", {Authorization: "Bearer admin-token"});
    expect(authorized.status).toBe(200);
    expect(authorized.headers.get("Set-Cookie")).toBeNull();
  });

  it("rejects invalid admin credentials and cross-origin form posts", async () => {
    env.ADMIN_API_TOKEN = "admin-token";
    for (const [origin, token] of [
      ["https://license.nerva.test", "wrong-token"], ["https://nerva.input", "admin-token"], ["", "admin-token"]
    ]) {
      const result = await postForm(env, "/admin/session", new URLSearchParams({token}), {Origin: origin});
      expect(result.status).toBe(403);
      expect(result.headers.get("Set-Cookie")).toBeNull();
    }
    expect((await get(env, "/admin", {Authorization: "Bearer wrong-token"})).status).toBe(403);
  });

  it("denies admin access when no email allowlist is configured", async () => {
    env.ADMIN_EMAIL_ALLOWLIST = "";

    const response = await get(env, "/admin", await accessHeaders(env));
    const payload = await json<{ error: string }>(response);

    expect(response.status).toBe(401);
    expect(payload.error).toBe("admin_required");
  });

  it("renders license details with activations and usage events for admin HTML requests", async () => {
    const seed = await createSeedLicense(env, {
      plan: "license",
      note: "detail page",
      expiresAt: "2126-01-01T00:00:00.000Z"
    });
    await postJson(env, "/v1/licenses/activate", {
      license_key: seed.licenseKey,
      machine_id: "macbook-pro-a"
    });
    await postJson(env, "/v1/usage", {
      license_key: seed.licenseKey,
      machine_id: "macbook-pro-a",
      events: [
        {
          type: "rewrite_error",
          status: 429,
          latency_ms: 1200,
          token_count: 42,
          error_code: "rate_limited",
          text: "must not be rendered"
        }
      ]
    });

    const response = await get(env, `/v1/admin/licenses/${seed.licenseId}`, {
      Accept: "text/html",
      ...(await accessHeaders(env))
    });
    const html = await response.text();

    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toContain("text/html");
    expect(html).toContain("License detail");
    expect(html).toContain(seed.licenseId);
    expect(html).toContain("detail page");
    expect(html).toContain(await hashMachineId(env, "macbook-pro-a"));
    expect(html).toContain("rewrite_error");
    expect(html).toContain("rate_limited");
    expect(html).not.toContain("must not be rendered");
  });

  it("creates a seed license from the admin form and shows the one-time key", async () => {
    const response = await postForm(
      env,
      "/v1/admin/licenses",
      new URLSearchParams({
        plan: "license",
        expires_at: "2126-01-01T00:00:00.000Z",
        max_machines: "1",
        note: "first seed tester"
      }),
      {
        Accept: "text/html",
        ...(await accessHeaders(env))
      }
    );
    const html = await response.text();
    const stored = await env.DB.prepare("SELECT COUNT(*) AS count FROM licenses")
      .bind()
      .first<{ count: number }>();

    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toContain("text/html");
    expect(html).toContain("Seed license created");
    expect(html).toMatch(/NERVA-[A-Z0-9_-]+/);
    expect(html).toContain("first seed tester");
    expect(stored?.count).toBe(1);
  });

  it("redirects back to admin after revoking a license from the admin form", async () => {
    const seed = await createSeedLicense(env, {
      plan: "license",
      note: "revoke me",
      expiresAt: "2126-01-01T00:00:00.000Z"
    });

    const response = await postForm(
      env,
      `/v1/admin/licenses/${seed.licenseId}/revoke`,
      new URLSearchParams(),
      {
        Accept: "text/html",
        ...(await accessHeaders(env))
      }
    );
    const row = await env.DB.prepare("SELECT * FROM licenses WHERE id = ?")
      .bind(seed.licenseId)
      .first<{ status: string }>();

    expect(response.status).toBe(303);
    expect(response.headers.get("Location")).toBe("https://license.nerva.test/admin");
    expect(row?.status).toBe("revoked");
  });

  it("lets admin release one activation so a single-machine license can move machines", async () => {
    const seed = await createSeedLicense(env, {
      plan: "license",
      note: "machine transfer",
      expiresAt: "2126-01-01T00:00:00.000Z"
    });
    await postJson(env, "/v1/licenses/activate", {
      license_key: seed.licenseKey,
      machine_id: "macbook-pro-a"
    });
    const blocked = await postJson(env, "/v1/licenses/activate", {
      license_key: seed.licenseKey,
      machine_id: "macbook-pro-b"
    });
    const detailJsonResponse = await get(env, `/v1/admin/licenses/${seed.licenseId}`, await accessHeaders(env));
    const detailJson = await json<{ activations: Array<{ id: string }> }>(detailJsonResponse);
    const activationId = detailJson.activations[0]?.id;
    const detail = await get(env, `/v1/admin/licenses/${seed.licenseId}`, {
      Accept: "text/html",
      ...(await accessHeaders(env))
    });
    const detailHtml = await detail.text();

    const release = await postForm(
      env,
      `/v1/admin/licenses/${seed.licenseId}/activations/${activationId}/release`,
      new URLSearchParams(),
      {
        Accept: "text/html",
        ...(await accessHeaders(env))
      }
    );
    const moved = await postJson(env, "/v1/licenses/activate", {
      license_key: seed.licenseKey,
      machine_id: "macbook-pro-b"
    });
    const activationCount = await env.DB.prepare("SELECT COUNT(*) AS count FROM activations WHERE license_id = ?")
      .bind(seed.licenseId)
      .first<{ count: number }>();

    expect(blocked.status).toBe(403);
    expect(detailHtml).toContain(`/v1/admin/licenses/${seed.licenseId}/activations/${activationId}/release`);
    expect(detailHtml).toContain("Release machine");
    expect(release.status).toBe(303);
    expect(release.headers.get("Location")).toBe(`https://license.nerva.test/v1/admin/licenses/${seed.licenseId}`);
    expect(moved.status).toBe(200);
    expect(activationCount?.count).toBe(1);
  });
});

describe("payment support workflow", () => {
  let env: Env;

  beforeEach(async () => {
    env = await createTestEnv();
    env.ADMIN_API_TOKEN = "admin-token";
  });

  it("accepts a payment screenshot submission and stores it for admin review", async () => {
    const form = new FormData();
    form.set("email", "buyer@nerva.test");
    form.set("contact", "wechat buyer");
    form.set("plan", "subscription");
    form.set("amount", "29");
    form.set("note", "paid with WeChat");
    form.set("screenshot", new File(["fake image"], "payment.png", { type: "image/png" }));

    const response = await worker.fetch(
      new Request("https://license.nerva.test/v1/payment-submissions", {
        method: "POST",
        body: form
      }),
      env
    );
    const payload = await json<{ id: string; status: string }>(response);
    const admin = await get(env, "/admin", {
      Accept: "text/html",
      Authorization: "Bearer admin-token"
    });
    const html = await admin.text();

    expect(response.status).toBe(200);
    expect(payload.status).toBe("pending");
    expect(payload.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(html).toContain("Payment submissions");
    expect(html).toContain("buyer@nerva.test");
    expect(html).toContain("paid with WeChat");
    expect(html).toContain(`/v1/admin/payment-submissions/${payload.id}/approve`);
  });

  it("rejects invalid payment submissions before storing screenshots", async () => {
    const form = new FormData();
    form.set("email", "buyer@nerva.test");
    form.set("plan", "enterprise");

    const response = await worker.fetch(
      new Request("https://license.nerva.test/v1/payment-submissions", {
        method: "POST",
        body: form
      }),
      env
    );
    const payload = await json<{ error: string }>(response);

    expect(response.status).toBe(400);
    expect(payload.error).toBe("invalid_payment_submission");
  });

  it("lets admin approve a payment submission and returns a one-time license key", async () => {
    const form = new FormData();
    form.set("email", "buyer@nerva.test");
    form.set("contact", "wechat buyer");
    form.set("plan", "license");
    form.set("amount", "199");
    form.set("screenshot", new File(["fake image"], "payment.png", { type: "image/png" }));
    const created = await worker.fetch(
      new Request("https://license.nerva.test/v1/payment-submissions", {
        method: "POST",
        body: form
      }),
      env
    );
    const createdPayload = await json<{ id: string }>(created);

    const approval = await postForm(
      env,
      `/v1/admin/payment-submissions/${createdPayload.id}/approve`,
      new URLSearchParams({
        max_machines: "1",
        review_note: "verified manually"
      }),
      {
        Accept: "text/html",
        Authorization: "Bearer admin-token"
      }
    );
    const html = await approval.text();
    const stored = await env.DB.prepare("SELECT COUNT(*) AS count FROM licenses")
      .bind()
      .first<{ count: number }>();

    expect(approval.status).toBe(200);
    expect(html).toContain("Payment approved");
    expect(html).toMatch(/NERVA-[A-Z0-9_-]+/);
    expect(html).toContain("verified manually");
    expect(stored?.count).toBe(1);
  });
});

describe("account auth", () => {
  let env: Env;

  beforeEach(async () => {
    env = await createTestEnv();
    env.RESEND_API_KEY = "re_test_key";
    env.RESEND_FROM_EMAIL = "Nerva Input <login@nerva.test>";
    env.PUBLIC_APP_URL = "https://nerva.test";
  });

  it("creates a magic login token and sends it through Resend", async () => {
    const sendEmail = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) =>
      new Response(JSON.stringify({ id: "email_123" }), {
        headers: { "Content-Type": "application/json" }
      })
    );
    env.fetch = sendEmail;

    const response = await postJson(env, "/v1/auth/request-login", {
      email: "Buyer@Nerva.test"
    });
    const payload = await json<{ status: string }>(response);

    expect(response.status).toBe(200);
    expect(payload.status).toBe("sent");
    expect(sendEmail).toHaveBeenCalledOnce();
    const [url, init] = sendEmail.mock.calls[0] as [RequestInfo | URL, RequestInit | undefined];
    expect(url).toBe("https://api.resend.com/emails");
    expect(init?.headers).toMatchObject({
      Authorization: "Bearer re_test_key",
      "User-Agent": "NervaInput/1.0"
    });
    expect(String(init?.body)).toContain("buyer@nerva.test");
    expect(String(init?.body)).toContain("https://nerva.test/login/verify?token=");
  });

  it("verifies a magic login token and sets a session cookie", async () => {
    let loginToken = "";
    env.fetch = vi.fn(async (_url, init) => {
      const body = JSON.parse(String(init?.body));
      loginToken = String(body.html).match(/token=([^\"<]+)/)?.[1] ?? "";
      return new Response(JSON.stringify({ id: "email_123" }), {
        headers: { "Content-Type": "application/json" }
      });
    });
    await postJson(env, "/v1/auth/request-login", { email: "buyer@nerva.test" });

    const response = await postJson(env, "/v1/auth/verify", { token: loginToken });
    const payload = await json<{ user: { email: string } }>(response);
    const cookie = response.headers.get("Set-Cookie") ?? "";

    expect(response.status).toBe(200);
    expect(payload.user.email).toBe("buyer@nerva.test");
    expect(cookie).toContain("nerva_session=");
    expect(cookie).toContain("HttpOnly");
  });

  it("returns only licenses owned by the logged-in account", async () => {
    let loginToken = "";
    env.fetch = vi.fn(async (_url, init) => {
      const body = JSON.parse(String(init?.body));
      loginToken = String(body.html).match(/token=([^\"<]+)/)?.[1] ?? "";
      return new Response(JSON.stringify({ id: "email_123" }), {
        headers: { "Content-Type": "application/json" }
      });
    });
    await postJson(env, "/v1/auth/request-login", { email: "buyer@nerva.test" });
    const verified = await postJson(env, "/v1/auth/verify", { token: loginToken });
    const sessionCookie = verified.headers.get("Set-Cookie")?.split(";")[0] ?? "";
    const owned = await createSeedLicense(env, {
      plan: "license",
      note: "owned",
      expiresAt: "2126-01-01T00:00:00.000Z"
    });
    const other = await createSeedLicense(env, {
      plan: "license",
      note: "other",
      expiresAt: "2126-01-01T00:00:00.000Z"
    });
    env.ADMIN_API_TOKEN = "admin-token";
    await postJson(env, "/v1/admin/licenses/assign-user", {
      license_id: owned.licenseId,
      email: "buyer@nerva.test"
    }, { Authorization: "Bearer admin-token" });

    const response = await get(env, "/v1/account/licenses", { Cookie: sessionCookie });
    const payload = await json<{ licenses: Array<{ id: string; note: string | null }> }>(response);

    expect(response.status).toBe(200);
    expect(payload.licenses.map((license) => license.id)).toContain(owned.licenseId);
    expect(payload.licenses.map((license) => license.id)).not.toContain(other.licenseId);
  });
});

describe("CORS", () => {
  let env: Env;

  beforeEach(async () => {
    env = await createTestEnv();
    env.STRIPE_SECRET_KEY = "sk_stripe_test";
    env.STRIPE_PRICE_ID = "price_subscription_monthly";
    env.PUBLIC_CHECKOUT_ORIGINS = "https://nerva.input";
  });

  it("limits browser origins to configured public pages and reserves admin for same-origin use", async () => {
    const requests = [
      ["/v1/billing/checkout", "https://unlisted.invalid"],
      ["/v1/account/licenses", "null"],
      ["/admin", "https://nerva.input"],
      ["/v1/admin/licenses", "https://nerva.input"]
    ];
    for (const [path, origin] of requests) {
      const response = await get(env, path, {Origin: origin});
      expect(response.status).toBe(403);
      expect(response.headers.get("Access-Control-Allow-Origin")).toBeNull();
    }
    env.PUBLIC_APP_URL = "https://app.example.com/";
    const response = await get(env, "/health", {Origin: "https://app.example.com"});
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe("https://app.example.com");
    expect(response.headers.get("Vary")).toContain("Origin");
  });

  it("answers public API preflight requests", async () => {
    const response = await worker.fetch(
      new Request("https://license.nerva.test/v1/billing/checkout", {
        method: "OPTIONS",
        headers: {
          Origin: "https://nerva.input",
          "Access-Control-Request-Method": "POST",
          "Access-Control-Request-Headers": "Content-Type"
        }
      }),
      env
    );

    expect(response.status).toBe(204);
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe("https://nerva.input");
    expect(response.headers.get("Access-Control-Allow-Credentials")).toBe("true");
    expect(response.headers.get("Access-Control-Allow-Methods")).toContain("POST");
    expect(response.headers.get("Access-Control-Allow-Headers")).toContain("Content-Type");
  });

  it("adds CORS headers to public checkout responses", async () => {
    env.fetch = vi.fn(async () =>
      new Response(JSON.stringify({ id: "cs_test_123", url: "https://checkout.stripe.test/session" }), {
        headers: { "Content-Type": "application/json" }
      })
    );

    const response = await worker.fetch(
      new Request("https://license.nerva.test/v1/billing/checkout", {
        method: "POST",
        headers: {
          Origin: "https://nerva.input",
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          email: "buyer@nerva.test",
          success_url: "https://nerva.input/pricing",
          cancel_url: "https://nerva.input/pricing"
        })
      }),
      env
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe("https://nerva.input");
    expect(response.headers.get("Access-Control-Allow-Credentials")).toBe("true");
  });
});

describe("bounded requests and the admin HTML contract", () => {
  let env: Env;
  const origin = "https://license.nerva.test";
  const encoder = new TextEncoder();

  beforeEach(async () => {
    env = await createTestEnv();
    env.ADMIN_API_TOKEN = "fixture-only";
  });

  function streamed(path: string, chunks: Uint8Array[], declared?: string) {
    const headers = new Headers({ Origin: origin, "Content-Type": "application/x-www-form-urlencoded" });
    if (declared !== undefined) headers.set("Content-Length", declared);
    const init = {
      method: "POST", headers, duplex: "half",
      body: new ReadableStream<Uint8Array>({
        start(controller) {
          for (const chunk of chunks) controller.enqueue(chunk);
          controller.close();
        }
      })
    };
    return worker.fetch(new Request(origin + path, init), env);
  }

  it("counts streamed bytes even with no length, a low declared length or multibyte text", async () => {
    const token = encoder.encode("token=fixture-only&note=");
    for (const length of [undefined, "12"]) {
      const login = await streamed("/admin/session", [token, encoder.encode("测".repeat(3000))], length);
      expect(login.status).toBe(413);
      expect(login.headers.get("Set-Cookie")).toBeNull();
      expect(await login.json()).toEqual({ error: "form_too_large" });
    }
    expect((await streamed("/admin/session", [token], "8193")).status).toBe(413);
    expect((await streamed("/admin/session", [token], "unknown")).status).toBe(400);
    const padded = encoder.encode("x".repeat(8192 - token.byteLength));
    expect((await streamed("/admin/session", [token, padded])).status).toBe(303);
    expect((await streamed("/admin/session", [token, padded, new Uint8Array(1)])).status).toBe(413);
  });

  it.each([
    ["/v1/licenses/check", 256 * 1024],
    ["/v1/stripe/webhook", 1024 * 1024],
    ["/v1/payment-submissions", 8 * 1024 * 1024 + 64 * 1024]
  ] as const)("caps %s before dispatch and parsing", async (path, limit) => {
    const response = await streamed(path, [new Uint8Array(limit), new Uint8Array(1)]);
    expect(response.status).toBe(413);
    expect(await response.json()).toEqual({ error: "body_too_large" });
  });

  it("uses the smaller screenshot allowance when no R2 binding is available", async () => {
    delete env.PAYMENT_SCREENSHOTS;
    const result = await streamed("/v1/payment-submissions", [new Uint8Array(1024 * 1024 + 64 * 1024 + 1)]);
    expect(result.status).toBe(413);
  });

  it("cancels an over-limit stream without waiting for an end marker", async () => {
    const cancel = vi.fn();
    const init = {
      method: "POST", duplex: "half",
      body: new ReadableStream<Uint8Array>({
        start(controller) { controller.enqueue(new Uint8Array(8193)); },
        cancel
      })
    };
    const response = await worker.fetch(new Request(origin + "/admin/session", init), env);
    expect(response.status).toBe(413);
    expect(cancel).toHaveBeenCalledOnce();
  });

  it("uses fixed-length HMACs for both Workers admin comparison paths", async () => {
    const compare = vi.fn((left: ArrayBuffer, right: ArrayBuffer) => {
      const provided = new Uint8Array(right);
      return new Uint8Array(left).every((byte, index) => provided[index] === byte);
    });
    const previous = Object.getOwnPropertyDescriptor(crypto.subtle, "timingSafeEqual");
    Object.defineProperty(crypto.subtle, "timingSafeEqual", { value: compare, configurable: true });
    try {
      const valid = await get(env, "/admin", { Authorization: "Bearer fixture-only" });
      const invalid = await postForm(env, "/admin/session", new URLSearchParams({ token: "bad" }), { Origin: origin });
      expect(valid.status).toBe(200);
      expect(invalid.status).toBe(403);
      expect(compare).toHaveBeenCalledTimes(2);
      for (const [left, right] of compare.mock.calls) {
        expect(left.byteLength).toBe(32);
        expect(right.byteLength).toBe(32);
      }
    } finally {
      if (previous) Object.defineProperty(crypto.subtle, "timingSafeEqual", previous);
      else Reflect.deleteProperty(crypto.subtle, "timingSafeEqual");
    }
  });

  it("gives each admin document a restrictive CSP and a distinct stylesheet nonce", async () => {
    const auth = { Accept: "text/html", Authorization: "Bearer fixture-only" };
    const pages = [
      await get(env, "/admin", { Accept: "text/html" }),
      await get(env, "/admin", auth),
      await postForm(env, "/v1/admin/licenses", new URLSearchParams({ plan: "license" }), auth)
    ];
    const nonces = new Set<string>();
    for (const page of pages) {
      const policy = page.headers.get("Content-Security-Policy");
      expect(policy).toContain("default-src 'none'");
      expect(policy).toContain("script-src 'none'");
      expect(policy).toContain("img-src data:");
      expect(policy).toContain("form-action 'self'");
      expect(policy).toContain("frame-ancestors 'none'");
      expect(policy).not.toContain("unsafe-inline");
      const html = await page.text();
      expect(html).not.toContain(" style=");
      if (page.status === 401) {
        expect(policy).toContain("style-src 'none'");
      } else {
        const nonce = html.match(/<style nonce="([A-Za-z0-9_-]+)">/)?.[1];
        expect(nonce).toBeTruthy();
        expect(policy).toContain(`style-src 'nonce-${nonce}'`);
        if (nonce) nonces.add(nonce);
      }
    }
    expect(nonces.size).toBe(2);
  });
});
