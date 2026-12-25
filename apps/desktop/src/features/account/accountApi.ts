"use client";

export type AccountLicense = {
  id: string;
  plan: "license" | "subscription";
  status: "active" | "revoked" | "expired";
  max_machines: number;
  expires_at: string;
  created_at: string;
  revoked_at: string | null;
  stripe_subscription_id: string | null;
  stripe_checkout_session_id: string | null;
  note: string | null;
};

export type AccountLicensesPayload = {
  user: {
    id: string;
    email: string;
  };
  licenses: AccountLicense[];
};

export const licenseApiUrl =
  process.env.NEXT_PUBLIC_NERVA_LICENSE_API_URL ?? "https://licensing.example.com";
