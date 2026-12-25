# Payment Support Workflow Design

## Goal

Add a floating support workflow to the pricing page so buyers can upload a WeChat payment screenshot and contact information. The operator reviews submissions in the existing admin console and approves valid payments to automatically generate a license key.

## Architecture

The first version is a local workflow inside the existing Cloudflare Worker, not an external Dify/n8n dependency. The Worker stores submission metadata in D1 and stores uploaded screenshots in R2. The admin console provides a human-in-the-loop approval step that calls the same seed-license path used by manual fulfillment.

This keeps the payment channel simple today and leaves a clean migration point for future workflow engines: submission creation and approval can emit webhooks later without changing the license issuance model.

## Data Model

`payment_submissions` stores:

- `id`
- `email`
- `contact`
- `plan`
- `amount`
- `note`
- `screenshot_key`
- `status`: `pending`, `approved`, `rejected`
- `license_id`
- `created_at`
- `reviewed_at`
- `review_note`

R2 stores screenshots under `payment-submissions/<id>/<safe filename>`.

## Flow

1. User opens `/pricing`.
2. User opens the floating support widget.
3. User selects a plan, enters email/contact, attaches a payment screenshot, and submits.
4. Worker validates fields and uploads the screenshot to R2.
5. Worker inserts a `pending` payment submission in D1.
6. Admin opens `/admin`, sees pending submissions, and reviews the screenshot.
7. Admin clicks Approve.
8. Worker creates a license, updates the submission with `approved` and `license_id`, and displays the one-time plaintext license key.

## Security

Public submission creation has strict size/type validation. Admin review and approval use the existing `ADMIN_API_TOKEN` or Cloudflare Access auth path. License keys are only shown once on approval; D1 stores only the hashed license key.

## Future Dify/n8n Migration

Later, the Worker can POST to a workflow webhook on `payment_submission.created` and `payment_submission.approved`. Dify/n8n can do OCR, notify Slack/Feishu, or draft a reply, while the Worker remains the source of truth for license issuance.
