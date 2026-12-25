# WeChat Manual Licensing Design

## Goal

Ship the commercial loop without waiting for Stripe: pricing shows a WeChat QR code, the operator confirms payment manually, and the licensing Worker admin console creates and returns license keys.

## Approach

Use `PAYMENT_PROVIDER=wechat_manual` as the default production mode for now. Stripe checkout and webhook code stays in place behind `PAYMENT_PROVIDER=stripe` so the future migration path remains intact.

The Worker admin area is protected by `ADMIN_API_TOKEN` first, because this is faster than Cloudflare Access setup. Cloudflare Access support remains available and can replace or supplement token auth later.

## Components

- Desktop landing/pricing page: present license and subscription purchase options, render a WeChat QR image or configured QR URL, and explain manual delivery.
- Licensing Worker config: add `PAYMENT_PROVIDER`, `WECHAT_QR_IMAGE_URL`, and `ADMIN_API_TOKEN`.
- Licensing Worker admin: accept token login via cookie or bearer token, then allow creating seed licenses from the existing admin form.
- Health/preflight: in `wechat_manual` mode, require D1, license pepper, entitlement signing, and admin auth; do not require Stripe secrets.

## Data Flow

1. User opens `/pricing`.
2. User scans WeChat QR code and pays.
3. Operator opens `/v1/admin?token=...` or sends `Authorization: Bearer ...`.
4. Operator creates a license with plan, email/note, max machines, and expiry.
5. Worker inserts only the license hash into D1 and displays the one-time plaintext license key.
6. Operator sends the key to the customer manually.

## Testing

- Unit tests cover provider-specific health checks and token admin auth.
- Existing Stripe tests continue to pass.
- Live deploy check should pass in `wechat_manual` mode after `ADMIN_API_TOKEN` is uploaded.
