# Lightweight Account Auth Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Implement email magic-link login and an account dashboard that lists a user's licenses.

**Architecture:** Add Worker-owned auth tables and session cookies. Use Resend REST for magic links. Link approved payment submissions and created licenses to user records by email.

**Tech Stack:** Cloudflare Workers, D1, TypeScript, Resend REST API, Next.js, React, Vitest.

---

### Task 1: Worker Tests

**Files:**
- Modify: `apps/licensing-worker/src/index.test.ts`
- Modify: `apps/licensing-worker/src/testSupport.ts`

**Steps:**
1. Add a failing test for `/v1/auth/request-login` creating a login token and calling Resend.
2. Add a failing test for `/v1/auth/verify` setting `nerva_session`.
3. Add a failing test for `/v1/account/licenses` returning only the logged-in user's licenses.
4. Run `npm test -- --run src/index.test.ts` and confirm red.

### Task 2: Worker Implementation

**Files:**
- Modify: `apps/licensing-worker/src/index.ts`
- Modify: `apps/licensing-worker/src/testSupport.ts`
- Modify: `apps/licensing-worker/schema.sql`
- Modify: `apps/licensing-worker/wrangler.toml`
- Modify: `apps/licensing-worker/README.md`

**Steps:**
1. Add `RESEND_API_KEY`, `RESEND_FROM_EMAIL`, and `PUBLIC_APP_URL` env fields.
2. Add auth and ownership schema.
3. Implement login request, verify, current user, logout, and account licenses endpoints.
4. Link approved payment submissions to users by email.
5. Run Worker tests/typecheck.

### Task 3: Frontend Login And Account

**Files:**
- Create: `apps/desktop/src/app/login/page.tsx`
- Create: `apps/desktop/src/app/login/verify/page.tsx`
- Create: `apps/desktop/src/app/account/page.tsx`
- Create: `apps/desktop/src/features/account/AccountDashboard.tsx`
- Create: `apps/desktop/src/features/account/LoginForm.tsx`
- Create: `apps/desktop/src/features/account/LoginVerify.tsx`

**Steps:**
1. Build compact login form.
2. Build verify page that consumes `token`.
3. Build account dashboard showing license rows.
4. Add account link from pricing support widget.
5. Run desktop lint/typecheck/build.

### Task 4: Deploy

**Files:**
- No source edits unless deploy exposes config gaps.

**Steps:**
1. Execute D1 schema migration.
2. Upload `RESEND_API_KEY` when available.
3. Deploy Worker.
4. Verify health remains ok.
5. Test login flow in local/stub mode or live if Resend key exists.
