import { describe, expect, it, vi } from "vitest";
import {
  failedLicenseRefresh, normalizeStoredLicense, postLicenseApi,
  type LicenseLocalState, type SignedEntitlement, type VerifiedSignedEntitlement
} from "../../desktop/electron/licenseGuard";
import worker, { createSeedLicense } from "./index";
import { createTestEnv } from "./testSupport";

// Exercise the real Worker response formats through the Electron HTTP adapter.
// Neither fetch implementation nor the D1 fixture ever contacts an external host.
describe("desktop refresh with an existing cached grant", () => {
  it.each([
    ["revoked", "revoked"], ["expired", "expired"], ["machine_not_activated", "needs_activation"]
  ] as const)("does not turn a %s check into offline access", async (reason, expected) => {
    const env = await createTestEnv();
    env.ADMIN_API_TOKEN = "fixture-only";
    const origin = "https://license.nerva.test";
    const admin = { Authorization: "Bearer fixture-only" };
    const seed = await createSeedLicense(env, { expiresAt: new Date(Date.now() + 60_000).toISOString() });
    const device = { license_key: seed.licenseKey, machine_id: "fixture-device" };
    const inProcess: typeof fetch = async (input, init) => worker.fetch(new Request(input, init), env);
    const activate = await postLicenseApi(origin + "/v1/licenses/activate", device, inProcess);
    const cached = activate.entitlement as VerifiedSignedEntitlement;
    const current: LicenseLocalState = { status: "active", signed_entitlement: cached };
    // Isolate the denial decision even under the most permissive cached-grant assumption.
    const previouslyValid = (item: SignedEntitlement | null | undefined): item is VerifiedSignedEntitlement =>
      item?.signature === cached.signature;
    expect(normalizeStoredLicense(current, previouslyValid).status).toBe("active");

    try {
      const management = origin + "/v1/admin/licenses/" + seed.licenseId;
      if (reason === "expired") {
        vi.setSystemTime(new Date(Date.now() + 120_000));
      } else {
        let action = "/revoke";
        if (reason === "machine_not_activated") {
          const info = await worker.fetch(new Request(management, { headers: admin }), env);
          const { activations } = await info.json() as { activations: { id: string }[] };
          action = `/activations/${activations[0].id}/release`;
        }
        const result = await worker.fetch(new Request(management + action, { method: "POST", headers: admin }), env);
        expect(result.status).toBe(200);
      }
      const error = await postLicenseApi(origin + "/v1/licenses/check", device, inProcess)
        .then(() => null, (failure: unknown) => failure);
      expect(error).toBeInstanceOf(Error);
      const state = failedLicenseRefresh(current, error, previouslyValid);
      expect(state).toMatchObject({ status: expected, error: reason, signed_entitlement: null });
      expect(normalizeStoredLicense(JSON.parse(JSON.stringify(state)), previouslyValid).status).toBe(expected);
    } finally {
      vi.useRealTimers();
    }
  });
});
