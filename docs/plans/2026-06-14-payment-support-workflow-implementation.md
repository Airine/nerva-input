# Payment Support Workflow Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Add a floating pricing-page support workflow that accepts payment screenshots and lets admin approve submissions to issue license keys.

**Architecture:** Store screenshot files in Cloudflare R2 and submission metadata in D1. Extend the existing Worker admin console with a pending-submissions queue and approve/reject actions. Keep the first frontend widget simple and self-contained inside the pricing feature.

**Tech Stack:** Next.js, React, Cloudflare Workers, D1, R2, TypeScript, Vitest.

---

### Task 1: Worker Tests

**Files:**
- Modify: `apps/licensing-worker/src/index.test.ts`
- Modify: `apps/licensing-worker/src/testSupport.ts`

**Steps:**
1. Write a failing test for `POST /v1/payment-submissions` accepting multipart form data with email/contact/plan/screenshot and returning a pending submission id.
2. Write a failing test for rejecting missing screenshot or invalid plan.
3. Write a failing test for admin approval creating a license and updating the submission to `approved`.
4. Run `npm test -- --run src/index.test.ts` and confirm the new tests fail for missing routes/queries.

### Task 2: Worker Implementation

**Files:**
- Modify: `apps/licensing-worker/src/index.ts`
- Modify: `apps/licensing-worker/src/testSupport.ts`
- Modify: `apps/licensing-worker/schema.sql`
- Modify: `apps/licensing-worker/wrangler.toml`
- Modify: `apps/licensing-worker/README.md`

**Steps:**
1. Add `PAYMENT_SCREENSHOTS` R2 binding to `Env` and `wrangler.toml`.
2. Add `payment_submissions` schema.
3. Implement `POST /v1/payment-submissions`.
4. Add admin listing UI for pending submissions.
5. Implement `POST /v1/admin/payment-submissions/:id/approve`.
6. Run Worker tests and typecheck.

### Task 3: Pricing Floating Support UI

**Files:**
- Modify: `apps/desktop/src/features/billing/PricingCheckout.tsx`

**Steps:**
1. Add a floating support button.
2. Add a compact panel with plan, email, contact, note, screenshot file input, and submit button.
3. Submit multipart form data to `POST /v1/payment-submissions`.
4. Display success/error status without leaving the page.
5. Run desktop lint, typecheck, and build.

### Task 4: Cloudflare Deploy

**Files:**
- No source changes unless deployment reveals a config issue.

**Steps:**
1. Create R2 bucket `nerva-input-payment-screenshots`.
2. Execute remote D1 schema migration.
3. Deploy Worker.
4. Run `npm run deploy:check`.
5. Submit a live test screenshot and approve it through admin API.
