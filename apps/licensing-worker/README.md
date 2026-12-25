# Nerva Input Licensing Worker

Cloudflare Worker backend for the Nerva Input DMG distribution path. It handles license activation, entitlement signing, manual WeChat payment fulfillment, future Stripe subscription checkout, the subscription-only DeepSeek proxy, usage/error metadata, and a protected admin console.

## Deployment Runbook

1. Generate the entitlement signing key pair.

```bash
npm --prefix apps/licensing-worker run keys
```

This runs `scripts/generate-entitlement-keys.mjs`.

The script prints two values:

- `ENTITLEMENT_PRIVATE_KEY`: Worker-only P-256 ECDSA private JWK. Store it with `wrangler secret put ENTITLEMENT_PRIVATE_KEY`.
- `NERVA_ENTITLEMENT_PUBLIC_KEY`: desktop build env. This public JWK is embedded in the Electron app so it can verify offline entitlements.

Never put `ENTITLEMENT_PRIVATE_KEY` in the desktop build, GitHub release assets, or public landing page.

2. Create and initialize D1.

```bash
cd apps/licensing-worker
wrangler d1 create nerva-input-licensing
wrangler d1 execute nerva-input-licensing --remote --file schema.sql
```

Update `wrangler.toml` with the D1 database id returned by Cloudflare.

Create the payment screenshot R2 bucket.

```bash
wrangler r2 bucket create nerva-input-payment-screenshots
```

3. Configure Worker secrets.

```bash
cd apps/licensing-worker
cp .dev.vars.example .dev.vars # local only; never commit real values
wrangler secret put STRIPE_SECRET_KEY
wrangler secret put STRIPE_WEBHOOK_SECRET
wrangler secret put DEEPSEEK_API_KEY
wrangler secret put RESEND_API_KEY
wrangler secret put LICENSE_KEY_PEPPER
wrangler secret put ENTITLEMENT_PRIVATE_KEY
wrangler secret put ADMIN_API_TOKEN
```

`LICENSE_KEY_PEPPER` must be stable and private. Rotating it invalidates license-key and machine-id hashes unless you run a migration.

4. Configure non-secret Worker vars in `wrangler.toml` or environment-specific config.

```toml
[vars]
PAYMENT_PROVIDER = "wechat_manual"
STRIPE_PRICE_ID = "price_..."
PUBLIC_CHECKOUT_ORIGINS = "https://nerva.input,https://nerva-input.pages.dev"
WECHAT_QR_IMAGE_URL = "https://nerva.input/wechat-pay-qr.png"
RESEND_FROM_EMAIL = "Nerva Input <login@nerva.input>"
PUBLIC_APP_URL = "https://nerva.input"
DEEPSEEK_BASE_URL = "https://api.deepseek.com"
DEEPSEEK_MODEL = "deepseek-v4-flash"
ADMIN_EMAIL_ALLOWLIST = "admin@example.com"
CF_ACCESS_TEAM_DOMAIN = "https://your-team.cloudflareaccess.com"
CF_ACCESS_AUD = "your-access-app-aud"
```

5. Configure manual WeChat fulfillment.

For the current fastest production path, keep `PAYMENT_PROVIDER = "wechat_manual"`.

- The public pricing page shows the WeChat QR code from `NEXT_PUBLIC_NERVA_WECHAT_QR_IMAGE_URL` or `WECHAT_QR_IMAGE_URL`.
- Buyers can submit a payment screenshot through the floating support widget on `/pricing`.
- Screenshot files are stored in R2 under `payment-submissions/<id>/...`; D1 stores only the object key and submission metadata.
- After payment is confirmed manually, open `/admin?token=<ADMIN_API_TOKEN>`.
- Review the `Payment submissions` queue and click `Approve`.
- Copy the one-time plaintext license key from the result page and send it to the customer.
- The raw key is not stored; D1 stores only `license_key_hash`.

`ADMIN_API_TOKEN` is the fast admin protection mode. Keep it private. Cloudflare Access can be added later by setting `ADMIN_EMAIL_ALLOWLIST`, `CF_ACCESS_TEAM_DOMAIN`, and `CF_ACCESS_AUD`.

6. Configure lightweight account login.

The public `/login` page requests an email magic link through `POST /v1/auth/request-login`. The Worker sends that email through Resend and stores only hashed one-time login tokens and hashed session tokens.

- Set `RESEND_API_KEY` as a Worker secret.
- Set `RESEND_FROM_EMAIL` to a verified Resend sender.
- Set `PUBLIC_APP_URL` to the public app origin that hosts `/login/verify` and `/account`. For local testing, use `http://127.0.0.1:3030`.
- The account dashboard calls `GET /v1/account/licenses` with credentials. Licenses created from approved payment submissions are linked to the buyer email automatically.

7. Configure Stripe for the future migration.

Set `PAYMENT_PROVIDER = "stripe"` when Stripe should become the active payment channel.

- Checkout is created through `POST /v1/billing/checkout`.
- Checkout creation requires `success_url` and `cancel_url` to share an origin in `PUBLIC_CHECKOUT_ORIGINS`; this prevents third-party pages from choosing where license keys are delivered.
- The success page reads the license through `GET /v1/billing/checkout-success?session_id=...`.
- Checkout redemption requires `metadata[nerva_client_reference_id]`, `status=complete`, and a subscription id on the Stripe Checkout Session. Sessions not created by the Nerva checkout endpoint are acknowledged by webhooks but do not mint licenses.
- Checkout redemption creates or reuses a `customers` row keyed by `stripe_customer_id`; `licenses.customer_id` stores the internal customer id, not the raw Stripe id.
- Subscription self-service is created through `POST /v1/billing/portal`. The desktop app calls this with the activated subscription license key and machine id, then opens the returned Stripe Billing Portal URL.
- Enable Stripe Billing Portal in the Stripe dashboard before production deploy. The portal should allow customers to update payment methods, cancel subscriptions, and return to the Nerva Input settings page.
- Add the Stripe webhook endpoint: `/v1/stripe/webhook`.
- Subscribe to at least `checkout.session.completed`, `customer.subscription.updated`, and `customer.subscription.deleted`.
- Set the webhook signing secret as `STRIPE_WEBHOOK_SECRET`.

8. Optionally protect the admin console with Cloudflare Access.

- Protect `/admin` and `/v1/admin/*`.
- Ensure Access forwards `Cf-Access-Jwt-Assertion`.
- Set `ADMIN_EMAIL_ALLOWLIST` for the operators who can create seed licenses, revoke licenses, release machine activations, and inspect activations/usage metadata.
- Copy the Access application AUD into `CF_ACCESS_AUD`; the Worker validates the JWT signature against the Access JWKS before trusting the email claim.

9. Deploy.

```bash
cd apps/licensing-worker
npm test
npm run typecheck
npm run deploy:check
wrangler d1 execute nerva-input-licensing --remote --file migrations/0002_account_auth.sql
wrangler deploy
```

10. Smoke the deployed Worker.

The smoke script always checks `/health`. It can optionally create a Stripe Checkout session and activate/check a dedicated smoke license.

```bash
cd apps/licensing-worker
NERVA_LICENSE_API_URL="https://license.example.com" npm run smoke:live
NERVA_LICENSE_API_URL="https://license.example.com" npm run smoke:live -- --email "buyer@example.com"
NERVA_LICENSE_API_URL="https://license.example.com" npm run smoke:live -- --license-key "NERVA-..." --machine-id "nerva-smoke-fixed-machine"
NERVA_LICENSE_API_URL="https://license.example.com" npm run smoke:live -- --license-key "NERVA-..." --machine-id "nerva-smoke-fixed-machine" --portal --portal-return-url "https://nerva.input/settings"
NERVA_LICENSE_API_URL="https://license.example.com" npm run smoke:live -- --license-key "NERVA-..." --machine-id "nerva-smoke-fixed-machine" --rewrite
```

Activation may consume a machine slot for a single-machine license. Use a dedicated smoke license for production tests.
Billing Portal smoke requires a subscription license created from Stripe Checkout so the license has an associated Stripe customer.

11. Create a seed license.

After `LICENSE_KEY_PEPPER` is set locally to the same value as the Worker secret, you can create a 100-year one-machine seed license directly in D1:

```bash
cd apps/licensing-worker
npm run seed:license -- --note "seed tester"
```

Use `--dry-run` first to inspect the SQL without writing:

```bash
npm run seed:license -- --dry-run --note "seed tester"
```

The command prints the raw license key once. D1 stores only `license_key_hash`; the raw key is not stored and cannot be recovered later.

12. Build desktop and public pages against the deployed Worker.

```bash
export NERVA_LICENSE_API_URL="https://license.example.com"
export NEXT_PUBLIC_NERVA_LICENSE_API_URL="https://license.example.com"
export NERVA_ENTITLEMENT_PUBLIC_KEY='{"kty":"EC","crv":"P-256","x":"...","y":"...","ext":true,"key_ops":["verify"]}'
scripts/build-desktop-dmg.sh
```

`NERVA_LICENSE_API_URL` is used by Electron main for activation/check/checkout. `NEXT_PUBLIC_NERVA_LICENSE_API_URL` is used by the public pricing and checkout-success pages. `NEXT_PUBLIC_NERVA_WECHAT_QR_IMAGE_URL` controls the WeChat QR image on the pricing page during manual fulfillment mode.
The DMG build refuses to run without those three values unless `NERVA_ALLOW_INCOMPLETE_COMMERCIAL_BUILD=1` is set for local-only UI/runtime experiments. The script writes `build/desktop/config/license.json` and packages it as `Contents/Resources/config/license.json`, so users who launch the installed app from Finder can still reach the deployed licensing Worker and verify signed entitlements offline. Never put `ENTITLEMENT_PRIVATE_KEY` in this config.

## Manual Acceptance

- Open `/admin` through Cloudflare Access and create a 100-year seed license.
- Activate that license in the desktop app on one machine.
- Confirm a second machine activation is rejected for `max_machines=1`.
- Open the license detail page, release the first machine activation, and confirm the license can activate a replacement machine.
- Revoke the license in `/admin`; an online refresh should disable Flow and rewrite.
- Complete Stripe Checkout and confirm `/checkout/success` displays a license key and an `nerva://activate` link that activates the desktop app.
- Activate the subscription license in the desktop app, click Manage Subscription, and confirm Stripe Billing Portal opens for the same Stripe customer.
- Use a subscription entitlement against `/v1/deepseek/rewrite`; usage rows should include status, latency, token count and error code, but no user input text.
