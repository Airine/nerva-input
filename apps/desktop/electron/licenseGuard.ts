type LicensePlan = "license" | "subscription";

type LicenseStatus = "needs_activation" | "active" | "grace" | "expired" | "revoked" | "error";

export type SignedEntitlement = {
  payload?: {
    license_id?: string;
    plan?: LicensePlan;
    status?: "active";
    features?: string[];
    expires_at?: string;
    machine_hash?: string;
    activated_at?: string;
    issued_at?: string;
    check_after?: string;
    grace_until?: string;
    signature_version?: "p256.v1";
  };
  signature?: string;
};

export type VerifiedSignedEntitlement = SignedEntitlement & {
  payload: Required<NonNullable<SignedEntitlement["payload"]>>;
  signature: string;
};

export type LicenseLocalState = {
  status?: LicenseStatus;
  plan?: LicensePlan;
  features?: string[];
  license_suffix?: string | null;
  signed_entitlement?: SignedEntitlement | null;
  last_check?: string | null;
  activated_at?: string | null;
  grace_until?: string | null;
  error?: string | null;
};

type Verify = (value: SignedEntitlement | null | undefined) => value is VerifiedSignedEntitlement;

class LicenseApiError extends Error {
  readonly transient: boolean;

  constructor(code: string, transient: boolean) {
    super(code);
    this.transient = transient;
  }
}

function requestFailure(error: unknown) {
  // Only transport failures raised by fetch are eligible for offline use.
  const transient = error instanceof TypeError ||
    (error instanceof Error && ["AbortError", "TimeoutError"].includes(error.name));
  return new LicenseApiError(transient ? "license_offline" : "license_check_failed", transient);
}

export async function postLicenseApi(url: string, body: unknown, fetcher: typeof fetch = fetch) {
  const endpoint = new URL(url);
  const request: RequestInit = {
    redirect: "manual", // Never forward a key or mistake a redirect for a network outage.
    signal: AbortSignal.timeout(10_000),
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  };
  let response: Response;
  try {
    response = await fetcher(endpoint, request);
  } catch (error) {
    throw requestFailure(error);
  }
  let decoded: unknown;
  try {
    decoded = await response.json();
  } catch (error) {
    // An unreadable 403 body is still an authoritative refusal.
    if (response.ok) throw requestFailure(error);
  }
  const payload = decoded && typeof decoded === "object" && !Array.isArray(decoded)
    ? decoded as Record<string, unknown> : {};
  if (!response.ok) {
    const value = payload.error ?? payload.status;
    const code = typeof value === "string" && /^[a-z_]{1,64}$/.test(value)
      ? value : `license_api_${response.status}`;
    throw new LicenseApiError(code, response.status >= 500 && response.status < 600);
  }
  return payload;
}

function inactive(state: LicenseLocalState, code: string): LicenseLocalState {
  const needsKey = ["machine_not_activated", "machine_limit_reached", "license_not_found",
    "missing_license_key", "invalid_entitlement"].includes(code);
  const status = code === "revoked" || code === "expired" ? code : needsKey ? "needs_activation" : "error";
  return {
    status, error: code, license_suffix: state.license_suffix, features: [],
    signed_entitlement: null, activated_at: null, grace_until: null
  };
}

export function normalizeStoredLicense(
  state: LicenseLocalState, verify: Verify, now = Date.now()
): LicenseLocalState {
  // Older clients persisted refused requests as "error" with the old token.
  // Never treat arbitrary cached errors or overdue checks as proof of an outage.
  if (state.status !== "active" && state.status !== "grace") {
    if (state.status === "revoked" || state.status === "expired") return inactive(state, state.status);
    return inactive(state, state.error ?? "missing_license_key");
  }
  const entitlement = state.signed_entitlement;
  if (!verify(entitlement)) return inactive(state, "invalid_entitlement");
  const checkAfterMs = Date.parse(entitlement.payload.check_after);
  const graceUntilMs = Date.parse(entitlement.payload.grace_until);
  if (state.status === "active" && checkAfterMs > now) return state;
  if (!(graceUntilMs > now)) return { ...state, status: "error", error: "offline_grace_expired" };
  if (state.status === "grace" && state.error === "license_offline") return state;
  return { ...state, status: "error", error: "license_refresh_due" };
}

export function canRefreshLicense(state: LicenseLocalState) {
  return state.status === "active" || state.status === "grace" ||
    (state.status === "error" && (state.error === "license_refresh_due" || state.error === "offline_grace_expired"));
}

export function failedLicenseRefresh(
  current: LicenseLocalState, error: unknown, verify: Verify, now = Date.now()
): LicenseLocalState {
  if (error instanceof LicenseApiError && error.transient) {
    if (current.status !== "active" && current.status !== "grace") return normalizeStoredLicense(current, verify, now);
    return normalizeStoredLicense({ ...current, status: "grace", error: "license_offline" }, verify, now);
  }
  const code = error instanceof LicenseApiError ? error.message :
    error instanceof Error && ["invalid_entitlement", "missing_license_key", "keychain_unavailable"].includes(error.message)
      ? error.message : "license_check_failed";
  return inactive(current, code);
}

export function serializeLicenseChanges() {
  let pending = Promise.resolve();
  return function change<T>(operation: () => Promise<T>): Promise<T> {
    const next = pending.then(operation);
    pending = next.then(() => undefined, () => undefined);
    return next;
  };
}

// A link is a suggestion, never permission to change the encrypted license.
// Keep a single short-lived value in memory and deliver it only once to settings.
export function createActivationPrefill() {
  let pending: { key: string; expires: number } | undefined;
  return {
    offer(value: string, now = Date.now()) {
      if (value.length > 4096 || /[\r\n\0]/.test(value)) return false;
      let url: URL;
      try { url = new URL(value); } catch { return false; }
      const keys = url.searchParams.getAll("license_key");
      const key = keys[0]?.trim();
      if (url.protocol !== "nerva:" || url.host !== "activate" || url.username || url.password ||
          !["", "/"].includes(url.pathname) || url.hash || keys.length !== 1 ||
          !key || key.length > 512 || /[\r\n\0]/.test(keys[0])) return false;
      pending = { key, expires: now + 5 * 60_000 };
      return true;
    },
    take(now = Date.now()) {
      const value = pending;
      pending = undefined;
      return value && now < value.expires ? value.key : null;
    }
  };
}
