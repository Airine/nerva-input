import type { Env } from "./index";

type Row = Record<string, unknown>;

type FakeD1Result<T = unknown> = {
  results?: T[];
  success: boolean;
  meta: Record<string, unknown>;
};

class FakeStatement {
  private values: unknown[] = [];

  constructor(
    private readonly db: FakeD1,
    private readonly sql: string
  ) {}

  bind(...values: unknown[]) {
    this.values = values;
    return this;
  }

  first<T = Row>() {
    return Promise.resolve((this.db.all(this.sql, this.values)[0] ?? null) as T | null);
  }

  all<T = Row>(): Promise<FakeD1Result<T>> {
    return Promise.resolve({
      results: this.db.all(this.sql, this.values) as T[],
      success: true,
      meta: {}
    });
  }

  run(): Promise<FakeD1Result> {
    this.db.run(this.sql, this.values);
    return Promise.resolve({ success: true, meta: {} });
  }
}

class FakeD1 {
  readonly customers: Row[] = [];
  readonly users: Row[] = [];
  readonly emailLoginTokens: Row[] = [];
  readonly userSessions: Row[] = [];
  readonly licenses: Row[] = [];
  readonly activations: Row[] = [];
  readonly usageEvents: Row[] = [];
  readonly stripeEvents: Row[] = [];
  readonly paymentSubmissions: Row[] = [];

  prepare(sql: string) {
    return new FakeStatement(this, sql);
  }

  all(sql: string, values: unknown[]) {
    const normalized = sql.replace(/\s+/g, " ").trim();
    if (normalized === "SELECT * FROM licenses WHERE license_key_hash = ?") {
      return this.licenses.filter((row) => row.license_key_hash === values[0]);
    }
    if (normalized === "SELECT * FROM licenses WHERE id = ?") {
      return this.licenses.filter((row) => row.id === values[0]);
    }
    if (
      normalized ===
      "SELECT id, plan, status, max_machines, expires_at, created_at, revoked_at, stripe_subscription_id, stripe_checkout_session_id, note FROM licenses WHERE user_id = ? ORDER BY created_at DESC LIMIT 100"
    ) {
      return [...this.licenses]
        .filter((row) => row.user_id === values[0])
        .sort((left, right) => String(right.created_at).localeCompare(String(left.created_at)))
        .map(
          ({
            id,
            plan,
            status,
            max_machines,
            expires_at,
            created_at,
            revoked_at,
            stripe_subscription_id,
            stripe_checkout_session_id,
            note
          }) => ({
            id,
            plan,
            status,
            max_machines,
            expires_at,
            created_at,
            revoked_at,
            stripe_subscription_id,
            stripe_checkout_session_id,
            note
          })
        );
    }
    if (normalized === "SELECT * FROM licenses WHERE stripe_checkout_session_id = ?") {
      return this.licenses.filter((row) => row.stripe_checkout_session_id === values[0]);
    }
    if (normalized === "SELECT license_key_hash FROM licenses WHERE id = ?") {
      return this.licenses
        .filter((row) => row.id === values[0])
        .map((row) => ({ license_key_hash: row.license_key_hash }));
    }
    if (
      normalized ===
      "SELECT customer_id, license_key_hash, stripe_checkout_session_id, stripe_subscription_id FROM licenses WHERE id = ?"
    ) {
      return this.licenses
        .filter((row) => row.id === values[0])
        .map((row) => ({
          customer_id: row.customer_id,
          license_key_hash: row.license_key_hash,
          stripe_checkout_session_id: row.stripe_checkout_session_id,
          stripe_subscription_id: row.stripe_subscription_id
        }));
    }
    if (normalized === "SELECT expires_at, stripe_subscription_id FROM licenses WHERE id = ?") {
      return this.licenses
        .filter((row) => row.id === values[0])
        .map((row) => ({
          expires_at: row.expires_at,
          stripe_subscription_id: row.stripe_subscription_id
        }));
    }
    if (
      normalized ===
      "SELECT license_key_hash, stripe_checkout_session_id, stripe_subscription_id FROM licenses WHERE id = ?"
    ) {
      return this.licenses
        .filter((row) => row.id === values[0])
        .map((row) => ({
          license_key_hash: row.license_key_hash,
          stripe_checkout_session_id: row.stripe_checkout_session_id,
          stripe_subscription_id: row.stripe_subscription_id
        }));
    }
    if (normalized === "SELECT COUNT(*) AS count FROM licenses") {
      return [{ count: this.licenses.length }];
    }
    if (normalized === "SELECT * FROM payment_submissions WHERE id = ?") {
      return this.paymentSubmissions.filter((row) => row.id === values[0]);
    }
    if (
      normalized ===
      "SELECT id, user_id, email, contact, plan, amount, note, screenshot_key, screenshot_data_url, status, license_id, created_at, reviewed_at, review_note FROM payment_submissions ORDER BY created_at DESC LIMIT 100"
    ) {
      return [...this.paymentSubmissions].sort((left, right) =>
        String(right.created_at).localeCompare(String(left.created_at))
      );
    }
    if (normalized === "SELECT * FROM customers WHERE stripe_customer_id = ?") {
      return this.customers.filter((row) => row.stripe_customer_id === values[0]);
    }
    if (normalized === "SELECT * FROM customers WHERE id = ?") {
      return this.customers.filter((row) => row.id === values[0]);
    }
    if (normalized === "SELECT * FROM users WHERE email = ?") {
      return this.users.filter((row) => row.email === values[0]);
    }
    if (normalized === "SELECT * FROM users WHERE id = ?") {
      return this.users.filter((row) => row.id === values[0]);
    }
    if (
      normalized ===
      "SELECT * FROM email_login_tokens WHERE token_hash = ? AND used_at IS NULL AND expires_at > ?"
    ) {
      return this.emailLoginTokens.filter(
        (row) => row.token_hash === values[0] && !row.used_at && String(row.expires_at) > String(values[1])
      );
    }
    if (
      normalized ===
      "SELECT users.id, users.email, users.created_at, users.last_login_at FROM user_sessions JOIN users ON users.id = user_sessions.user_id WHERE user_sessions.session_hash = ? AND user_sessions.expires_at > ?"
    ) {
      const session = this.userSessions.find(
        (row) => row.session_hash === values[0] && String(row.expires_at) > String(values[1])
      );
      if (!session) {
        return [];
      }
      return this.users
        .filter((row) => row.id === session.user_id)
        .map(({ id, email, created_at, last_login_at }) => ({ id, email, created_at, last_login_at }));
    }
    if (normalized === "SELECT * FROM activations WHERE license_id = ? AND machine_hash = ?") {
      return this.activations.filter(
        (row) => row.license_id === values[0] && row.machine_hash === values[1]
      );
    }
    if (normalized === "SELECT COUNT(*) AS count FROM activations WHERE license_id = ?") {
      return [{ count: this.activations.filter((row) => row.license_id === values[0]).length }];
    }
    if (normalized === "SELECT COUNT(*) AS count FROM stripe_events") {
      return [{ count: this.stripeEvents.length }];
    }
    if (normalized === "SELECT id FROM stripe_events WHERE id = ?") {
      return this.stripeEvents
        .filter((row) => row.id === values[0])
        .map((row) => ({ id: row.id }));
    }
    if (
      normalized ===
      "SELECT id, machine_hash, activated_at, last_seen_at FROM activations WHERE license_id = ?"
    ) {
      return this.activations
        .filter((row) => row.license_id === values[0])
        .map(({ id, machine_hash, activated_at, last_seen_at }) => ({
          id,
          machine_hash,
          activated_at,
          last_seen_at
        }));
    }
    if (
      normalized ===
      "SELECT event_type, status_code, latency_ms, token_count, error_code, created_at FROM usage_events WHERE license_id = ? ORDER BY created_at DESC LIMIT 100"
    ) {
      return this.usageEvents
        .filter((row) => row.license_id === values[0])
        .map(({ event_type, status_code, latency_ms, token_count, error_code, created_at }) => ({
          event_type,
          status_code,
          latency_ms,
          token_count,
          error_code,
          created_at
        }));
    }
    if (
      normalized ===
      "SELECT id, plan, status, max_machines, expires_at, created_at, revoked_at, stripe_subscription_id, stripe_checkout_session_id, note FROM licenses ORDER BY created_at DESC LIMIT 100"
    ) {
      return [...this.licenses]
        .sort((left, right) => String(right.created_at).localeCompare(String(left.created_at)))
        .map(
          ({
            id,
            plan,
            status,
            max_machines,
            expires_at,
            created_at,
            revoked_at,
            stripe_subscription_id,
            stripe_checkout_session_id,
            note
          }) => ({
            id,
            plan,
            status,
            max_machines,
            expires_at,
            created_at,
            revoked_at,
            stripe_subscription_id,
            stripe_checkout_session_id,
            note
          })
        );
    }
    throw new Error(`Unsupported fake D1 query: ${normalized}`);
  }

  run(sql: string, values: unknown[]) {
    const normalized = sql.replace(/\s+/g, " ").trim();
    if (normalized.startsWith("INSERT INTO customers ")) {
      this.customers.push({
        id: values[0],
        email: values[1],
        stripe_customer_id: values[2],
        created_at: values[3]
      });
      return;
    }
    if (normalized.startsWith("INSERT INTO users ")) {
      this.users.push({
        id: values[0],
        email: values[1],
        created_at: values[2],
        last_login_at: values[3]
      });
      return;
    }
    if (normalized.startsWith("INSERT INTO email_login_tokens ")) {
      this.emailLoginTokens.push({
        id: values[0],
        email: values[1],
        token_hash: values[2],
        expires_at: values[3],
        used_at: values[4],
        created_at: values[5]
      });
      return;
    }
    if (normalized.startsWith("INSERT INTO user_sessions ")) {
      this.userSessions.push({
        id: values[0],
        user_id: values[1],
        session_hash: values[2],
        expires_at: values[3],
        created_at: values[4]
      });
      return;
    }
    if (normalized.startsWith("INSERT INTO licenses ")) {
      this.licenses.push({
        id: values[0],
        user_id: values[1],
        customer_id: values[2],
        license_key_hash: values[3],
        plan: values[4],
        status: values[5],
        max_machines: values[6],
        expires_at: values[7],
        created_at: values[8],
        revoked_at: values[9],
        stripe_subscription_id: values[10],
        stripe_checkout_session_id: values[11],
        note: values[12]
      });
      return;
    }
    if (normalized.startsWith("INSERT INTO activations ")) {
      this.activations.push({
        id: values[0],
        license_id: values[1],
        machine_hash: values[2],
        activated_at: values[3],
        last_seen_at: values[4]
      });
      return;
    }
    if (normalized === "UPDATE activations SET last_seen_at = ? WHERE id = ?") {
      for (const row of this.activations) {
        if (row.id === values[1]) {
          row.last_seen_at = values[0];
        }
      }
      return;
    }
    if (normalized === "DELETE FROM activations WHERE license_id = ? AND id = ?") {
      const index = this.activations.findIndex(
        (row) => row.license_id === values[0] && row.id === values[1]
      );
      if (index >= 0) {
        this.activations.splice(index, 1);
      }
      return;
    }
    if (normalized === "UPDATE licenses SET status = ?, revoked_at = ? WHERE id = ?") {
      for (const row of this.licenses) {
        if (row.id === values[2]) {
          row.status = values[0];
          row.revoked_at = values[1];
        }
      }
      return;
    }
    if (normalized === "UPDATE licenses SET user_id = ? WHERE id = ?") {
      for (const row of this.licenses) {
        if (row.id === values[1]) {
          row.user_id = values[0];
        }
      }
      return;
    }
    if (normalized === "UPDATE email_login_tokens SET used_at = ? WHERE id = ?") {
      for (const row of this.emailLoginTokens) {
        if (row.id === values[1]) {
          row.used_at = values[0];
        }
      }
      return;
    }
    if (normalized === "UPDATE users SET last_login_at = ? WHERE id = ?") {
      for (const row of this.users) {
        if (row.id === values[1]) {
          row.last_login_at = values[0];
        }
      }
      return;
    }
    if (normalized === "UPDATE licenses SET status = ?, expires_at = ? WHERE stripe_subscription_id = ?") {
      for (const row of this.licenses) {
        if (row.stripe_subscription_id === values[2]) {
          row.status = values[0];
          row.expires_at = values[1];
        }
      }
      return;
    }
    if (normalized === "UPDATE licenses SET status = ?, revoked_at = ? WHERE stripe_subscription_id = ?") {
      for (const row of this.licenses) {
        if (row.stripe_subscription_id === values[2]) {
          row.status = values[0];
          row.revoked_at = values[1];
        }
      }
      return;
    }
    if (normalized.startsWith("INSERT INTO usage_events ")) {
      this.usageEvents.push({
        id: values[0],
        license_id: values[1],
        activation_id: values[2],
        machine_hash: values[3],
        event_type: values[4],
        status_code: values[5],
        latency_ms: values[6],
        token_count: values[7],
        error_code: values[8],
        created_at: values[9]
      });
      return;
    }
    if (normalized.startsWith("INSERT INTO payment_submissions ")) {
      this.paymentSubmissions.push({
        id: values[0],
        user_id: values[1],
        email: values[2],
        contact: values[3],
        plan: values[4],
        amount: values[5],
        note: values[6],
        screenshot_key: values[7],
        screenshot_data_url: values[8],
        status: values[9],
        license_id: values[10],
        created_at: values[11],
        reviewed_at: values[12],
        review_note: values[13]
      });
      return;
    }
    if (normalized === "UPDATE payment_submissions SET status = ?, user_id = ?, license_id = ?, reviewed_at = ?, review_note = ? WHERE id = ?") {
      for (const row of this.paymentSubmissions) {
        if (row.id === values[5]) {
          row.status = values[0];
          row.user_id = values[1];
          row.license_id = values[2];
          row.reviewed_at = values[3];
          row.review_note = values[4];
        }
      }
      return;
    }
    if (normalized.startsWith("INSERT OR IGNORE INTO stripe_events ")) {
      if (!this.stripeEvents.some((row) => row.id === values[0])) {
        this.stripeEvents.push({
          id: values[0],
          type: values[1],
          payload_json: values[2],
          processed_at: values[3]
        });
      }
      return;
    }
    throw new Error(`Unsupported fake D1 mutation: ${normalized}`);
  }
}

class FakeR2Bucket {
  readonly objects = new Map<string, { value: ArrayBuffer; options?: unknown }>();

  put(key: string, value: ArrayBuffer, options?: unknown) {
    this.objects.set(key, { value, options });
    return Promise.resolve({ key }) as unknown as ReturnType<R2Bucket["put"]>;
  }
}

async function privateKeyJwk() {
  const pair = await crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["sign", "verify"]
  );
  return JSON.stringify(await crypto.subtle.exportKey("jwk", pair.privateKey));
}

export async function createTestEnv(): Promise<Env> {
  return {
    DB: new FakeD1() as unknown as D1Database,
    PAYMENT_SCREENSHOTS: new FakeR2Bucket() as unknown as R2Bucket,
    LICENSE_KEY_PEPPER: "test-pepper",
    ENTITLEMENT_PRIVATE_KEY: await privateKeyJwk(),
    DEEPSEEK_API_KEY: "sk-test",
    ADMIN_EMAIL_ALLOWLIST: "admin@nerva.test"
  };
}

export async function readUsageEvents(env: Env) {
  const fake = env.DB as unknown as FakeD1;
  return fake.usageEvents;
}
