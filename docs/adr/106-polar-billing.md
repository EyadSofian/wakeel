# ADR-106: Polar as merchant of record, in place of Paddle

**Status:** accepted (2026-12-14). Asked "توافق على ADR-106 وأدمج #312 وبعده #313 وأنشر؟", Eyad wrote "موافق، ادمج #312 و#313 وانشر واعمل ديبلوي".
**Owner input:** Eyad, 2026-12-14: set up Polar on the existing organization `wakeelk` (id `071ac709-d153-48fa-ab23-456ca52e1d53`), **production**, with products that mirror the Back Office catalogue. Asked whether Polar replaces Paddle or runs beside it, he chose "Polar in place of Paddle". Offered sandbox first, he chose production directly.
**Changes:** C6 in `docs/marketing/commercial-decisions.md` (Paddle) is reopened and answered Polar. ADR-077's provider sections (§1 "Paddle Billing only", the Paddle facts table, §3's signature scheme, §8's `PADDLE_*` variables) are replaced by §§1–4 below. ADR-077's **design** stays: server-issued checkout intents and claims, a webhook handler that persists then enqueues, a reducer instead of state transitions, entitlements derived and never trusted from the browser, the portal for self-service, and emulator and eval traffic never billable.
**Builds on:** ADR-077 (billing design), ADR-098 (plan versions, prices and the `subscriptions` table), ADR-088 (platform-managed model keys).

**Nothing in this ADR is implemented.** No billing code exists on `main` at `7be09fb5`.

## Context

ADR-077 chose Paddle because Stripe does not onboard Egyptian sellers and Paddle is a merchant of record. It was never approved and nothing of it was built.

Polar is also a merchant of record: it is the seller, it collects, it charges tax and it issues receipts. It pays out through Stripe Connect Express, and Polar's supported-countries page lists **Egypt** for payouts. Stripe Payments does not have to be available in the seller's country, because Polar takes the payment. The bank account must be in Egypt, in Egyptian pounds; Polar notes that most multi-currency accounts fail Stripe's Connect verification.

What `main` has since ADR-077 was written:

- `plans` and `plan_prices` (0025, 0027, 0033, 0034): versioned, immutable once published. Seeded v1 prices in USD cents: Starter 20000 / 228000, Business 40000 / 456000, Agency 60000 / 684000 (monthly / annual).
- `subscriptions` (0035, ADR-098 §4): a **platform** table, one live row per workspace, set by an administrator, with stored states `active`, `suspended`, `cancelled`. "It records no payment."
- The legal pages in `apps/marketing/src/content/legal.ts` name Paddle as merchant of record in eight places, and `commercial.ts` types `billingProvider` as `"paddle" | "creem" | "other" | null`.

### Facts this design is built on

Read from Polar's documentation and Polar's own agent toolkit on 2026-12-14, not from memory. The agent-toolkit skills are Polar's guidance for agents, not its API reference; anything marked (toolkit) is checked again against the installed `@polar-sh/sdk` types before code is written.

| Fact | Value | Source |
|---|---|---|
| Signature scheme | Standard Webhooks for secrets created on or after 2026-09-08: headers `webhook-id`, `webhook-timestamp`, `webhook-signature`; HMAC-SHA256 over `{id}.{timestamp}.{rawBody}`; `v1,<base64>`; key is the base64-decoded part after `whsec_` | polar.sh/docs/integrate/webhooks/delivery; Standard Webhooks spec |
| Verify in TypeScript | `webhooks.validateEvent(body, headers, secret)` from `@polar-sh/sdk/2026-10`; verification failure → 403, unknown type → 202, other → 400 | delivery |
| Raw body | Required; re-serialising breaks the signature | delivery |
| Timestamp tolerance | SDK rejects more than five minutes from the server clock | delivery |
| Delivery | Redelivery reuses the same id; handle each event more than once safely | delivery |
| Ordering | "Order isn't guaranteed"; read timestamps and statuses from the payload | delivery, events |
| Dedupe key | `webhook-id` header, not `data.id` (shared across `order.created` and `order.paid`) | delivery; toolkit |
| Deadline and retries | 2xx within 10 seconds; 10 attempts with backoff up to 20 minutes apart | delivery |
| Endpoint disabled | After 10 consecutive failed events; pending events skipped, members emailed, redelivery possible for 90 days | delivery, endpoints |
| Secret rotation | "Reset secret" invalidates the old secret at once; no overlap window | endpoints |
| Access | `subscription.canceled` does not end access; `subscription.revoked` does. `customer.state_changed` is recommended for access, `order.paid` for fulfilment | events |
| Checkout | `POST /v1/checkouts/` server-side; `products` (ids, buyer picks one), `external_customer_id`, `metadata` (copied to the order and the subscription), `success_url` with `{CHECKOUT_ID}`; sessions expire after 24 hours; the redirect is not proof of payment | features/checkout/session |
| Portal | `POST /v1/customer-sessions/` with `external_customer_id` → `customer_portal_url`, temporary | features/customer-portal; toolkit |
| Products | One billing interval per product; monthly and annual are two products; amounts in cents; archiving stops new checkouts and keeps existing subscriptions renewing | features/products |
| Fastify | `@polar-sh/fastify` is deprecated; use `@polar-sh/sdk` directly. SDK ≥ 1.0 needs Node 22 | toolkit |
| Token scopes | `checkouts:write`, `customer_sessions:write` for the API; webhooks need only the secret | toolkit |

Three of those change ADR-077's details. **The dedupe key is a header**, not a body field. **The deadline is 10 seconds**, not five, and the tolerance is five minutes, so ADR-077's departure from the provider's default is no longer needed. **Secret rotation has no overlap**, so a rotation is a short, planned outage of the webhook route, covered by Polar's redelivery.

## Options

1. **Keep Paddle.** ADR-077 as written. The owner has chosen otherwise.
2. **Polar beside Paddle.** Two providers and a `BillingAdapter` between them. ADR-077 §1 rejected an abstraction over one implementation; two providers with no customers on either is the same guess twice. Rejected.
3. **Polar in place of Paddle** *(chosen by the owner)*. ADR-077's design on Polar's mechanics.

## Decision

### 1. Polar only

One provider, called through `@polar-sh/sdk` from `packages/billing` and the api. No `BillingAdapter`. No framework adapter: `@polar-sh/fastify` is deprecated.

### 2. Products mirror plan versions

A Polar product is one plan version at one interval. Starter, Business and Agency v1 at monthly and annual are **six products**, in USD, at the cents stored in `plan_prices`.

- `plan_prices` gains `polar_product_id text unique null`. It is filled by an audited administrator action that creates the product in Polar and stores the id in one step, or links a product that already exists after checking its price, currency and interval against the row. It is never in source.
- The six v1 products are created during setup (2026-12-14), each only after the owner confirms it, and carry `metadata: { planKey, planVersion, interval, planPriceId }` so the link action can match them without anyone typing an id.
- A published price is immutable (ADR-098), so a price change is a new plan version and a **new** product. The old product is archived: no new checkouts, existing subscriptions keep renewing on it, and its `plan_prices` row still resolves their plan version.
- The checkout offers only products whose plan version is published and public.

### 3. The webhook route

`POST /v1/billing/polar/webhook`, as ADR-077 §3 with these changes:

- Verify with `validateEvent` over the raw buffer. The route gets its own content-type parser that keeps the bytes; no `fastify-raw-body` dependency.
- `billing_events` is keyed by `webhook-id` (was `paddle_event_id`). Insert on conflict do nothing, enqueue, `200`. Unknown event types answer `202` and are stored, so Polar does not retry them.
- Answer within 10 seconds; the insert and the enqueue are the whole handler.
- An alert fires on any non-2xx answer, because ten consecutive failures disable the endpoint and skip pending events.

### 4. The reducer and the subscription

ADR-077 §4 and §5 stand: the worker reduces, keeps a high-water mark per subscription, and writes whole state only from a strictly newer event. The ordering field is the payload's event timestamp; which field Polar treats as authoritative is checked against the installed SDK types in build step 2 and written into this ADR before step 4 starts.

ADR-098's `subscriptions` table is the one table. It gains `provider text null check (provider in ('polar'))`, `polar_subscription_id text unique null` and `polar_customer_external_id text null`. A row with `provider = 'polar'` is written only by the reducer; a row with `provider is null` is an administrator's subscription as today. Polar's statuses map onto the stored ones: `active` and `trialing` → `active`; `past_due` → `active` with a grace flag; `canceled` with access left → `active` with `cancelled_at` set; `revoked` → `cancelled`. Entitlement stays derived from these rows (ADR-077 §5, ADR-098).

### 5. Checkout, claims and the portal

ADR-077 §6 stands, on Polar:

- The api mints a checkout intent, then creates the checkout session server-side with `metadata: { intentId }` and `success_url` carrying `{CHECKOUT_ID}`. The access token never reaches the browser.
- For a signed-in owner buying for an existing workspace, `external_customer_id` is the workspace id. For a guest, it is omitted and the claim binds the workspace after sign-up, as ADR-077 designed. The email is never the credential.
- Self-service changes, invoices and receipts go to Polar's portal through `customer-sessions`, created per request, never cached or framed.

### 6. Production, and what stays locked

The owner chose production for the `wakeelk` organization. Polar blocks production checkouts until it has reviewed the organization, so creating products takes no money. What is still 🔒 **HUMAN REVIEW REQUIRED**:

- Creating the six products: each is shown with its price and interval and created only after the owner says yes.
- Creating the production access token and webhook endpoint: the owner creates them, and stores them as Railway variables. Neither is ever written in chat, in a log, or in the repository.
- Turning on the paid CTAs: still blocked on C1, C7, C8 and C11 (ADR-077 "Blocked on").

Configuration, in `packages/config/src/env.ts`, backend-only, secret-marked, and the code refuses to start with a placeholder: `POLAR_ACCESS_TOKEN`, `POLAR_WEBHOOK_SECRET`, `POLAR_ENVIRONMENT` (`sandbox` | `production`). Tests use a fake Polar and fixtures signed with a test `whsec_` secret.

### 7. Legal pages

The terms, refunds and privacy pages name Paddle eight times. They change to Polar in the same PR that turns on checkout, not before, and that change goes through the legal review notes like every other policy edit. `commercial.ts`'s `billingProvider` gains `"polar"`.

## Consequences

**Good.** One merchant of record that pays out to Egypt, with tax, receipts and card data outside Wakeelk. ADR-077's security design carries over unchanged. A longer webhook deadline and tolerance than Paddle's. Products tied to plan versions keep ADR-098's promise that a customer keeps the version they bought.

**Costs.** No secret-rotation overlap. An endpoint that fails ten times in a row is disabled and needs a person. Every price change creates a Polar product. Two of the facts above come from Polar's agent toolkit rather than its API reference and must be re-checked against the SDK types. A sole trader's Egyptian bank account in EGP is a payout requirement the owner has to meet.

**Blocked on.** This ADR's approval. Then, as ADR-077: C1, C7, C8, C11, and Polar's review of the organization.

## Amendments from the first build (2026-12-14, branch `p35-1-polar-billing`)

Eyad asked for customers to be able to pay the next day. What was built differs from §§1–5 above in these ways, each recorded here rather than silently:

1. **No SDK.** `@polar-sh/sdk` needs Node 24 from 1.1 on and the platform runs Node 22, so the api calls Polar's REST API with zod (`apps/api/src/billing/polar.ts`) and verifies Standard Webhooks itself (`apps/api/src/billing/signature.ts`), trying the same two keys Polar's SDK tries. No new dependency. Field names were read from SDK 1.6.0's types.
2. **No `plan_prices.polar_product_id`.** The six products carry `metadata.planPriceId`. A checkout finds the live product by that metadata and refuses (`plan_not_for_sale_online`) unless it has exactly one fixed price equal to the catalogue's amount, currency and interval. The webhook maps a subscription to a plan through the same metadata. No Polar id is stored in source or typed by hand, and the Back Office link action (build step 6) is not needed.
3. **Columns are named for any provider:** `subscriptions.provider`, `provider_subscription_id`, `provider_modified_at` (the high-water mark, Polar's `modified_at`, else `created_at`) and `cancel_at_period_end`. `billing_events` is keyed by `webhook-id`. Migration `0039_polar_billing.sql`.
4. **The webhook applies in the request, not through the worker.** Storing and reducing is one short transaction, well inside Polar's 10 seconds, and avoids a queue for six events a day. A database failure answers 500 and Polar retries. An event that cannot be matched (no workspace, unknown product, second paid subscription) is stored with its error code and no `processed_at`, answered 202, and logged at error; redelivering it from Polar runs it again.
5. **Signed-in owners only.** Guest checkout and claims (ADR-077 §6) are not built. A visitor signs up, creates a workspace, then pays from Settings → Billing. Paying is a new owner-only permission, `billing.manage`, never an API-key scope. `external_customer_id` is the workspace id, so Polar's customer is the workspace.
6. **A payment replaces an administrator's subscription** (cancelled with the reason "Replaced by a subscription paid through Polar."). A second paid subscription is refused at checkout (`billing_subscription_active`) and, if one arrives anyway, is stored unapplied.
7. **Status mapping**, in `polarSubscriptionState`: `active`, `trialing`, `past_due` → `active` (past due runs into the existing 14-day grace, then lapses); `canceled` not yet ended → `active` to `ends_at` with `cancelAtPeriodEnd`; ended, `unpaid`, `incomplete_expired`, `trial_ended` → `cancelled`; `paused` → `suspended`; `incomplete` grants nothing.
8. **Optional configuration.** Without both `POLAR_ACCESS_TOKEN` and `POLAR_WEBHOOK_SECRET` the api starts and payments are off; `POLAR_ENVIRONMENT` defaults to `sandbox`. Setup is in `docs/runbooks/polar-billing.md`.

9. **Pay first, then sign up (2026-12-14, Eyad: after payment the buyer must land in their own workspace with the plan on).** Builds ADR-077 §6, which amendment 5 had deferred:
   - The pricing page calls `POST /v1/billing/checkout-intents` with no session. The api mints `cki_…` and a 32-byte secret and stores only the secret's SHA-256 (migration `0040_checkout_intents.sql`, a platform table, column `claimed_workspace_id`). The secret goes back in an HttpOnly, `SameSite=Lax`, `Secure` cookie, `wakeel_checkout`, never in a URL. It is the browser-held secret ADR-077 asked for, kept out of JavaScript. Polar gets only the intent id, in the checkout metadata it copies to the subscription. The route allows 10 intents per address per 10 minutes, in process.
   - Polar returns the buyer to `/billing/welcome` in the Studio. The redirect grants nothing.
   - The webhook finds no workspace for a pay-first subscription (no external id), so it holds the newest state on the intent, under the same high-water mark, and reports `held`.
   - The buyer signs up or signs in, picks or creates a workspace they own, and `POST /v1/workspaces/:id/billing/claim` (`billing.manage`, owner only) writes the subscription row from the held state exactly as a webhook would, in one transaction with marking the intent claimed. A second claim to the same workspace is a no-op; to another it is `billing_claim_taken`. The email on the receipt is never used.
   - After the claim the api sets the workspace id as Polar's external id on the customer. This is best effort and needs the `customers:write` scope. `subscriptions.provider_customer_id` makes renewals, the portal and the order list work without it.
   - An unpaid intent expires after 7 days. A paid one never expires, because the buyer has paid.
   - **Payments and invoices:** `GET /v1/workspaces/:id/billing/orders` lists the customer's Polar orders. `POST …/orders/:orderId/invoice` generates the invoice if needed and returns its URL. Both need `workspace.update` (owners and admins). Another customer's order is `not_found`. The token needs `orders:read` and `orders:write` for these.

10. **Wakeelk's own invoice PDF (2026-12-14, PRs #317 and #318; withdrawn by amendment 11).** The api rendered a branded PDF for each Polar order on download (`invoice.pdf`, for the customer and the Back Office), beside Polar's invoice. The code cited "amendment 10", but this ADR never recorded it.

11. **Polar's invoice is the only invoice (2026-12-14).** Polar's Master Services Terms §10.1 say the seller "shall not issue any invoice or make any demand for payment to any Buyer in a Transaction", because Polar is the seller (§4.1). Asked whether to remove the PDF and have every download open Polar's invoice, Eyad wrote "أيوه، ابدأ". So:
    - The `invoice.pdf` routes are removed, for the customer and the Back Office, together with the renderer, its fonts and logo, and the `pdfkit` dependency. Both paths answer 404.
    - Every "Download invoice" button, in the Studio's payments table, in the notice after a checkout, and in the Back Office, calls `POST …/orders/:orderId/invoice` and opens Polar's invoice in a new tab. The Back Office uses a new route, `POST /v1/admin/workspaces/:id/billing/orders/:orderId/invoice`, with `subscriptions.read`.
    - Polar refuses to generate an invoice for an order with no billing name or address (422). The api answers `billing_invoice_needs_address`, and its fix sends the customer to Manage billing (Polar's portal). Polar's invoice cannot be changed once it is made.
    - The Billing page and the payments table stay as they were. Only the invoice changed.

## Build order, when approved

ADR-077's order, on Polar. Tests first throughout.

1. Migration: `plan_prices.polar_product_id`, `subscriptions.provider`, `polar_subscription_id`, `polar_customer_external_id`, `billing_events`, `checkout_intents`; zod contracts.
2. `packages/billing`: verification wrapper and event schemas, with Standard Webhooks test vectors. No network.
3. Webhook route: raw body, verify, persist, enqueue. Fake Polar; duplicate, reordered, forged and expired cases.
4. Reducer and entitlement, table-driven, fake clock.
5. Checkout intents and claims, with the takeover attempts as tests.
6. Back Office action "Create in Polar" and "Link Polar product" for a published price; the six v1 products linked through it. 🔒
7. Pricing-page checkout and the portal link, behind a flag that is off. Legal pages switched in the same PR. 🔒
