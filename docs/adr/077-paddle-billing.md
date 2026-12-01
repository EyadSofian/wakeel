# ADR-077 — Paddle Billing: subscriptions, guest checkout and workspace entitlements

Status: proposed · Date: 2026-12-01 · Task: 11.x (billing, after ADR-052 quotas)

Supersedes nothing. Answers open question 6 ("Payment provider") and depends on owner decisions C1, C6, C7 and C8 in `docs/marketing/commercial-decisions.md`.

**Nothing in this ADR is implemented.** It is the design to argue with before any billing code exists.

## Context

Open question 6 decided "no provider in the MVP: metering produces roll-ups and a `BillingAdapter` interface; invoices are manual." The owner now wants to submit a Paddle merchant application and take subscriptions. That reopens it.

What the repository has today, verified on `main` at `58c52fb6`:

- `workspaces.plan` — a `text` column, `default 'free'`, constrained only to `^[a-z][a-z0-9_]{0,31}$`. Nothing reads it to grant or refuse anything.
- `PLAN_DEFAULTS` in `packages/config/src/limits.ts` — six numbers, the same for every workspace.
- `usage_events`, `usage_daily`, `usage_sources` and the roll-up worker: metering exists and works.
- No subscription, entitlement, price, invoice or payment table. No payment provider code of any kind, Stripe included. The only mentions of Stripe or Paddle in the whole tree are in `docs/00-open-questions.md`.
- `memberships.role` is the only authority model: `owner`, `admin`, `builder`, `viewer`.
- Outbound webhook delivery with signing, retries and a delivery log (`webhook_deliveries`, ADR-028). **Inbound** signed webhooks exist only on the Bridge, for tenant traffic.
- `outbox_events` — the existing pattern for "commit now, do the work after".

So this is a green field, which is the good news: there is no Stripe-shaped code to unpick, and no `BillingAdapter` abstraction to honour either. ADR-052 (quota reservations and operator plan limits) is still an unmerged proposal in PR #120; this ADR assumes its `plan limits` idea but does not depend on its code.

Paddle is a **merchant of record**: it is the seller, it collects, it handles tax, and it pays out. That is the reason to choose it — Stripe does not onboard Egyptian sellers, and Paddle's unsupported-country list does not include Egypt. It also means Paddle, not Wakeelk, holds the customer relationship for payment purposes, and our side of it is: send people to a Paddle checkout, believe only Paddle's webhooks, and show the state.

### Facts this design is built on

Read from Paddle's current Billing documentation on 2026-12-01, not from memory:

| Fact | Value |
|---|---|
| Signature header | `Paddle-Signature`, case-insensitive, `ts=<unix>;h1=<hex>`; at least one `h1`, more during secret rotation |
| Signed payload | `ts + ":" + rawBody`, HMAC-SHA256, hex, secret used as-is |
| Raw body | Required. "Don't transform or process the raw body of the request, including adding whitespace." |
| Timestamp tolerance | Paddle's own SDKs reject events older than five seconds |
| Secret format | One per notification destination, prefixed `pdl_ntfset_` |
| Delivery | At-least-once. "You may receive the same event more than once." |
| Ordering | "We can't guarantee the order of delivery for webhooks." Compare `occurred_at`. |
| Dedupe key | `event_id` (`evt_` prefix) |
| Response deadline | HTTP 200 within five seconds, or it is retried |
| Retries | Live: up to 60 attempts over about two days, `60 × n^1.1` seconds |
| Subscription statuses | `trialing`, `active`, `past_due`, `paused`, `canceled` |
| Transaction statuses | `draft`, `ready`, `billed`, `paid`, `completed`, `canceled`, `past_due` |
| Guest custom data | Paddle.js `customData`, a JSON object with at least one key, "copied to the related subscription when created" |
| Portal | `POST /customers/{customer_id}/portal-sessions`; returns `data.urls.*` carrying a temporary token; links must not be cached or framed |

Two of those shape everything below. **At-least-once with no ordering guarantee** means the webhook handler cannot be a sequence of state transitions; it has to be a reducer over a set. **200 within five seconds** means it cannot do the work inline.

## Options

### How a visitor becomes a paying workspace

1. **Register first, then pay.** The orthodox flow. Simplest to secure: the subscription attaches to a known user. The owner has asked for guest checkout, and a sign-up wall before a $600 commitment loses people.
2. **Guest checkout, then match by email.** Paddle creates the customer at checkout; afterwards, find or create a Wakeelk user with that email and give them the workspace. **Rejected.** A Paddle customer email is an unverified string from a third party. Anyone who pays with `eyad@engosoft.com` would be handed that account. This is the account-takeover hole the brief names, and no amount of care elsewhere closes it.
3. **Guest checkout bound to a server-issued claim** *(chosen)*. Before the checkout opens, the api mints a single-use `checkout intent`. Its id goes into Paddle's `customData`; its secret goes to the browser. The webhook, when payment is verified, records a **claim** against the intent. The person then signs up or signs in normally and redeems the claim by presenting the secret. The email is never the credential.

### Where entitlements live

1. **Reuse `workspaces.plan`.** One text column. No history, no status, nothing to reconcile against, and a bad webhook can only be repaired by hand. Rejected.
2. **Extend RBAC.** Rejected outright: a role says what a member may do, an entitlement says what the workspace has bought. Conflating them means a downgrade silently demotes people, and an `owner` of an expired workspace stops being an owner. The brief asks for these to be separate and it is right.
3. **A derived entitlement row per workspace** *(chosen)*, computed from the provider state we hold and never written by hand.

## Decision

### 1. Paddle Billing only

Paddle Billing, never Classic. One provider; no `BillingAdapter` interface and no second provider in parallel — an abstraction over one implementation is a guess about the second one. If a second provider is ever needed, that is when the seam gets designed, with two real cases to look at.

### 2. Tables

Four new tables, `packages/db/migrations/0025_billing.sql`.

**`billing_customers`** and **`billing_subscriptions`** are tenant tables: `workspace_id text not null`, RLS enabled and forced, the standard policy, a two-tenant test each, all access through `withWorkspace`.

```
billing_customers      workspace_id, paddle_customer_id (ctm_, unique), email_at_checkout, created_at
billing_subscriptions  id (bsub_), workspace_id, paddle_subscription_id (sub_, unique),
                       paddle_customer_id, paddle_product_id, paddle_price_id,
                       status (trialing|active|past_due|paused|canceled),
                       plan (text, matches workspaces.plan), billing_period (monthly|annual),
                       current_period_ends_at, trial_ends_at, canceled_at, scheduled_change jsonb,
                       occurred_at    -- the high-water mark, see §4
                       created_at, updated_at
```

`email_at_checkout` is kept as evidence, never as an identity. It is never used to find a user.

**`billing_events`** and **`checkout_intents`** are **platform** tables with no `workspace_id` and no RLS, like `users` and `sessions`. This is a deliberate exception to the tenant-table rule and the reason this ADR exists: a webhook arrives before any workspace is known, and a guest checkout happens before any workspace exists. There is nothing to scope them to. They are reachable only from the webhook route and the redemption route, never from a tenant query path, and `app_rw` keeps no `BYPASSRLS`.

```
billing_events     paddle_event_id (evt_, primary key), event_type, occurred_at,
                   received_at, payload jsonb, processed_at, error_code
checkout_intents   id (cki_), secret_hash (sha-256; the secret is never stored),
                   plan, billing_period, expires_at, created_at,
                   -- filled by the webhook once payment is verified:
                   paddle_customer_id, paddle_subscription_id, paddle_transaction_id,
                   claimed_at, claimed_by (users.id), workspace_id
```

`payload` is parsed with its zod schema on read and on write. Ids follow ADR-012 and are minted only through `packages/contracts/src/ids.ts`.

### 3. The webhook route

`POST /v1/billing/paddle/webhook`, on the api, unauthenticated by session and authenticated by signature.

- **Raw body.** Fastify parses `application/json` into an object by default, and the signature is over bytes. The route gets its own content-type parser that keeps the buffer. The parsed object is derived from that same buffer afterwards, never re-serialised.
- **Verify.** Split `Paddle-Signature` on `;`, then each part on `=`. Compute HMAC-SHA256 of `` `${ts}:${raw}` `` with the destination secret. Compare against **every** `h1` present, with `timingSafeEqual`, so secret rotation does not drop events. Reject if `|now - ts|` exceeds the tolerance.
- **Tolerance.** Paddle's SDKs use five seconds. Five seconds across a public network, a Railway edge, Caddy and a cold Node process is tight enough to drop real events. We use `SIGNATURE_TOLERANCE_SECONDS`, the value this repository already applies to inbound Bridge signatures, and the replay protection that matters is `event_id`, not the clock. Recorded here because it is a deliberate departure from Paddle's default and not an oversight.
- **Persist, then answer.** `insert into billing_events ... on conflict (paddle_event_id) do nothing`, enqueue, `200`. That is one insert and one enqueue, comfortably inside five seconds whatever the api is doing. A duplicate delivery conflicts, is not enqueued twice, and still gets `200`.
- **No secrets anywhere.** The signature, the secret and the `Authorization` header never reach a log, a trace or a prompt. The payload holds no card data — Paddle never sends any — but it does hold an email, so it is subject to the usual redaction rules.

A failure has a code, a title and a fix, and appears in the trace, like every other failure.

### 4. Out-of-order events

The worker reduces, it does not transition.

`subscription.updated` is a catch-all: Paddle's own documentation says it covers renewals, upgrades, pauses, resumes and cancellations. Two of them can arrive in the wrong order, and the later-arriving one must not win.

- Every subscription row keeps `occurred_at`.
- An event whose `occurred_at` is **older than or equal to** the row's is recorded as processed and changes nothing.
- Only a strictly newer event writes, and it writes the whole subscription state from the payload, not a delta.

So the row is always the newest event Paddle has told us about, and replaying the full history in any order lands on the same answer. `subscription.created`, `.activated`, `.updated`, `.canceled`, `.past_due`, `.paused`, `.resumed` and `.trialing` all run the same reducer. Each step is one transaction and safe to run again.

### 5. Entitlement is derived, server-authoritative, and never trusted from the client

```
entitlement(workspace) = f(billing_subscriptions rows for that workspace)
```

`active` or `trialing` → the plan's capabilities and limits. `past_due` → still served, flagged, for a grace period the owner sets. `paused`, `canceled`, or no row → `free`. Computed in `packages/contracts` so engine and api agree, read through `withWorkspace`, and never sent by the browser as an input.

`workspaces.plan` becomes a **cache** of this, maintained by the worker, so existing queries keep working. The subscription rows are the truth. `memberships.role` is untouched: a `viewer` on a paid workspace is still a viewer, and an `owner` of a lapsed workspace is still an owner.

Plan limits come from ADR-052 if it is approved, and from `PLAN_DEFAULTS` per plan name if it is not.

### 6. Guest checkout, and the account that cannot be stolen

```
Pricing → POST /v1/billing/checkout-intents  →  { intentId, secret }
       → Paddle.js openCheckout({ items, customData: { intentId }, settings.successUrl })
       → Paddle hosts the payment. Wakeelk never sees a card.
       → transaction.completed / subscription.created  →  webhook  →  worker:
             verify intent, not expired, not claimed
             fill paddle_* ids, set claimed_at = null
       → browser lands on successUrl, holding the secret
       → "Payment received. Create your account to finish."
       → normal sign-up or sign-in (ADR-066 unchanged, email verification unchanged)
       → POST /v1/billing/claims  { intentId, secret }  with a session
             → create the workspace, membership owner, billing_customers,
               billing_subscriptions; set claimed_at, claimed_by
```

The properties that matter:

- **No provisioning on the redirect.** `successUrl` shows a page. It grants nothing. Paddle's own documentation is explicit that custom data arrives on the event, and the event is the only thing the worker believes. Someone who forges a redirect gets a page saying payment was received and an intent with no claim on it, which redeems to nothing.
- **No entitlement before verified payment.** The claim is only fillable from a signature-verified `transaction.completed` or `subscription.created`.
- **No takeover by email.** Redemption needs the secret, which only the browser that opened the checkout has, and a Wakeelk session, which needs the normal sign-in. Paying with someone else's email attaches nothing to their account.
- **Single use.** `claimed_at` is set in the same transaction that creates the workspace, under `select ... for update`. A replayed redemption is `already_claimed`.
- **Expiry.** Unclaimed intents expire. An expired-but-paid intent is an operator problem with a code and a runbook entry, not a silent loss — the person has paid and must get their workspace.
- **Existing users.** The same route, with a session that already has workspaces: the subscription attaches to the workspace they choose, and the choice needs `owner`.

An intent secret is a credential: minted with the platform CSPRNG, stored only as a SHA-256 hash, never logged.

### 7. Plan changes, trials and the portal

- **Self-service changes go to Paddle's Customer Portal.** `POST /customers/{ctm_}/portal-sessions`, links rendered server-side, never cached and never framed, exactly as Paddle requires. Invoices and billing history come from the same portal. Building our own would mean reimplementing proration against Paddle's API for no gain.
- **Proration is an explicit policy, and it is an owner decision.** The recommendation: an upgrade bills the difference immediately; a downgrade takes effect at the next renewal with no credit. Both are stated on the pricing page and in the refunds policy before anyone pays. **This is a new commercial decision (call it C11) and must not be guessed.**
- **Trials.** `trialing` entitles the full plan. `trial_ends_at` is shown. No card-less trial is designed here because none is offered (C9).
- **Dunning belongs to Paddle.** `past_due` is shown with a portal link to fix the card. Wakeelk sends no payment email of its own; Paddle is the merchant of record and owns that conversation.
- **Cancellation** keeps the workspace readable to its members and stops paid capability at `current_period_ends_at`. Export before delete, per the terms already drafted.

### 8. Sandbox and live are separate, and cannot be crossed

Separate Paddle accounts, separate keys, separate notification destinations, separate secrets. `PADDLE_ENVIRONMENT` is `sandbox` or `live`, `PADDLE_API_KEY`, `PADDLE_WEBHOOK_SECRET`, `PADDLE_CLIENT_TOKEN`, and the price ids come from configuration, not from source. All of it in `packages/config/src/env.ts` with the rest, backend-only, secret-marked.

**No price id, product id or webhook secret is invented anywhere in this repository.** They do not exist until the owner creates them in a real Paddle account, and the code refuses to start rather than fall back to a placeholder. Tests use a fake Paddle and fixtures.

### 9. Emulator and eval traffic is still not billable

Unchanged and restated because it is now money: emulator and eval turns are never counted as conversations, never metered against an allowance and never rate-limited as live traffic.

## Consequences

**Good.** Paddle is merchant of record, so an Egyptian individual can sell, and tax and invoicing are not ours. No card data touches Wakeelk, so the PCI surface is Paddle's. The reducer design means a lost, duplicated or reordered webhook is survivable by replay, and Paddle keeps 90 days of replayable notifications. Entitlements stay out of RBAC, so neither can corrupt the other.

**Costs.** Two new platform tables without RLS, which is a real exception to a rule this repository is otherwise strict about, and it needs review on that basis alone. The guest-checkout claim is a new credential type with its own failure modes, the worst of which — someone pays and never completes the claim — needs a runbook and an operator tool before launch, not after. Paddle's portal is a redirect away from our interface, so the billing experience is partly theirs. A five-second webhook deadline makes the api's cold-start behaviour a billing concern.

**What this does not do.** No usage-based or overage billing: the plan is a flat platform fee and metering stays reporting-only. No seat billing. No multi-currency: USD only, matching the published pricing. No self-hosted or dedicated licensing. Enterprise stays a manual invoice and is deliberately not wired to Paddle.

**Blocked on.** C1 (what Standard actually includes), C6 (billing provider, formally), C7 (refund and cancellation terms), C8 (legal operator identity), and a new C11 (proration policy). Until those land, the published pricing CTAs stay on `/contact`. ADR-076 (the marketing site) must also be approved, since the checkout lives on its pricing page.

## Build order, when approved

Each step is a task, a branch and a PR; tests first throughout; nothing touches money until the last.

1. `0025_billing.sql` with the two-tenant tests, and the zod contracts.
2. Signature verification in `packages/billing`, as a pure function with Paddle's documented test vectors plus the rotation and tolerance cases. No network.
3. The webhook route: raw body, verify, persist, enqueue, `200`. Integration tests with a fake Paddle, including duplicate, reordered, forged and expired events.
4. The reducer and the entitlement function, table-driven, with the fake clock.
5. Checkout intents and claim redemption, with the takeover attempts written as tests that must fail to sign in.
6. Pricing-page checkout and the portal link in Studio, behind a flag that is off.
7. End to end in Paddle **sandbox** only. 🔒 **HUMAN REVIEW REQUIRED** before any live key exists.

Steps 1 to 5 create no financial transaction and can be built and tested before the Paddle account is approved.
