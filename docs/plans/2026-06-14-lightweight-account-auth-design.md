# Lightweight Account Auth Design

## Goal

Add a lightweight registration and account system so buyers can log in with email, verify ownership through Resend magic links, and see their licenses in a personal dashboard.

## Scope

First version:

- Email magic-link login through Resend.
- Session cookie managed by the licensing Worker.
- `/account` page showing licenses linked to the logged-in email.
- Payment submissions continue to accept email from non-logged-in users.
- Admin approval links license ownership to the submission email.

Deferred:

- Full OAuth provider flows.
- Passwords.
- Automatic email delivery of license keys.
- Team accounts, billing invoices, subscription self-service beyond existing Stripe-ready code.

## Architecture

The Cloudflare Worker remains the source of truth. It owns users, sessions, login tokens, and license lookup. The desktop/landing Next app renders `/login` and `/account`, then calls the Worker APIs with cookies.

Resend is called directly over REST:

- `POST https://api.resend.com/emails`
- `Authorization: Bearer <RESEND_API_KEY>`
- `User-Agent: NervaInput/1.0`

## Data Model

Add:

- `users`: `id`, `email`, `created_at`, `last_login_at`
- `email_login_tokens`: hashed token records with `email`, `expires_at`, `used_at`
- `user_sessions`: hashed session tokens with `user_id`, `expires_at`, `created_at`

Extend:

- `licenses.user_id`
- `payment_submissions.user_id`

The raw login token and session token are never stored. They are HMAC-hashed with `LICENSE_KEY_PEPPER`.

## Flow

1. User enters email on `/login`.
2. Desktop app posts to `/v1/auth/request-login`.
3. Worker creates a one-time login token and sends a magic link through Resend.
4. User opens `/login/verify?token=...`.
5. Desktop app posts to `/v1/auth/verify`.
6. Worker creates or updates the user, creates a session, and sets `nerva_session`.
7. `/account` calls `/v1/account/licenses` with credentials.
8. Worker returns licenses owned by the session user.

## OAuth Future

Add `oauth_accounts(user_id, provider, provider_subject, email, created_at)` later. The account dashboard and license ownership continue to key off `users.id`.
