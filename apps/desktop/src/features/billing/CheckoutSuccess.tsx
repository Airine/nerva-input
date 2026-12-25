"use client";

import { useEffect, useState } from "react";

const licenseApiUrl =
  process.env.NEXT_PUBLIC_NERVA_LICENSE_API_URL ?? "https://license.nerva.input";

type CheckoutLicense = {
  license_id: string;
  license_key: string;
  plan: string;
  status: string;
  expires_at: string;
};

export function CheckoutSuccess() {
  const [license, setLicense] = useState<CheckoutLicense | null>(null);
  const [status, setStatus] = useState("Loading license");

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const sessionId = params.get("session_id");
    if (!sessionId) {
      setStatus("Missing session_id");
      return;
    }

    void fetch(`${licenseApiUrl}/v1/billing/checkout-success?session_id=${encodeURIComponent(sessionId)}`)
      .then(async (response) => {
        const payload = (await response.json()) as CheckoutLicense & { error?: string };
        if (!response.ok) {
          throw new Error(payload.error ?? "checkout_success_failed");
        }
        setLicense(payload);
        setStatus("License ready");
      })
      .catch((error) => {
        setStatus(error instanceof Error ? error.message : "License lookup failed");
      });
  }, []);

  const copyLicense = async () => {
    if (!license?.license_key) {
      return;
    }
    await navigator.clipboard.writeText(license.license_key);
    setStatus("License key copied");
  };

  const activationUrl = license?.license_key
    ? `nerva://activate?license_key=${encodeURIComponent(license.license_key)}`
    : "";

  return (
    <section className="grid min-h-screen place-items-center bg-[#101014] px-6 py-12 text-white">
      <div className="grid w-full max-w-2xl gap-5 rounded-md border border-white/10 bg-white/[0.045] p-6">
        <div>
          <div className="text-sm uppercase tracking-[0.18em] text-white/45">Checkout success</div>
          <h1 className="mt-2 text-2xl font-semibold tracking-normal">Activate Nerva Input</h1>
          <p className="mt-2 text-sm leading-6 text-white/55">
            Copy this key into the Nerva Input desktop app. The key is derived from this Stripe checkout session and is not stored as plaintext by the licensing service.
          </p>
        </div>

        <div className="rounded-md border border-white/10 bg-black/20 p-4">
          <div className="text-xs uppercase tracking-[0.16em] text-white/35">license_key</div>
          <div className="mt-2 break-all font-mono text-lg text-white">
            {license?.license_key ?? status}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            className="rounded-md bg-white px-4 py-2 text-sm font-medium text-black hover:bg-white/90 disabled:opacity-40"
            disabled={!license?.license_key}
            onClick={() => void copyLicense()}
            type="button"
          >
            Copy license key
          </button>
          <a
            aria-disabled={!activationUrl}
            className={`rounded-md border border-white/10 px-4 py-2 text-sm text-white/75 hover:bg-white/10 ${
              activationUrl ? "" : "pointer-events-none opacity-40"
            }`}
            href={activationUrl || undefined}
          >
            Activate in Nerva Input
          </a>
          <span className="text-sm text-white/45">{status}</span>
        </div>
      </div>
    </section>
  );
}
