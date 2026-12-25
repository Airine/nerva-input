# WeChat Manual Licensing Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Add a WeChat manual payment path and token-protected license admin workflow while keeping Stripe code ready for later migration.

**Architecture:** Add a payment-provider mode flag to the Worker and landing page. In `wechat_manual` mode, pricing renders QR/manual delivery and deploy checks ignore Stripe; admin auth is satisfied by `ADMIN_API_TOKEN` or existing Cloudflare Access.

**Tech Stack:** Cloudflare Workers, D1, TypeScript, Next.js, React, Vitest.

---

### Task 1: Worker Tests

**Files:**
- Modify: `apps/licensing-worker/src/index.test.ts`
- Modify: `apps/licensing-worker/src/testSupport.ts`

**Steps:**
1. Add failing tests for `PAYMENT_PROVIDER=wechat_manual` health not requiring Stripe.
2. Add failing tests for `/v1/admin` accepting a valid `token` query and setting an admin cookie.
3. Add failing tests for invalid admin token returning 403.
4. Run `npm test -- --run`.

### Task 2: Worker Implementation

**Files:**
- Modify: `apps/licensing-worker/src/index.ts`
- Modify: `apps/licensing-worker/scripts/deploy-check.mjs`
- Modify: `apps/licensing-worker/wrangler.toml`
- Modify: `apps/licensing-worker/README.md`

**Steps:**
1. Add `PAYMENT_PROVIDER`, `WECHAT_QR_IMAGE_URL`, and `ADMIN_API_TOKEN` env fields.
2. Add token/cookie admin auth alongside Cloudflare Access auth.
3. Make health and deploy preflight provider-aware.
4. Keep Stripe endpoints returning configured errors unless `PAYMENT_PROVIDER=stripe`.
5. Run Worker tests and typecheck.

### Task 3: Pricing UI

**Files:**
- Modify: `apps/desktop/src/features/billing/PricingCheckout.tsx`
- Modify: `apps/desktop/src/app/pricing/page.tsx`

**Steps:**
1. Replace Stripe-first copy with WeChat QR/manual delivery copy.
2. Keep a future Stripe branch or migration note in code via provider config.
3. Ensure mobile/desktop layout is readable and not a marketing-only page.
4. Run desktop lint/typecheck/build.

### Task 4: Deploy

**Files:**
- No code edits unless deploy reveals a config-only issue.

**Steps:**
1. Generate and upload `ADMIN_API_TOKEN`.
2. Deploy Worker.
3. Run `npm run deploy:check`.
4. Verify `/health`.
5. Open/admin smoke with token and create or verify a license.
