# Runbook: payments through Polar (ADR-106)

Polar is the merchant of record. It sells, charges tax and pays out. Wakeelk opens checkouts for workspace owners and believes only Polar's signed webhooks.

## What exists in Polar (organization `wakeelk`, production)

Six private products, created 2026-12-14, one per plan version and interval. Each carries `metadata.planPriceId`, which is how the api finds it. Nothing else links them.

| Product | Interval | USD | `planPriceId` |
|---|---|---|---|
| Wakeelk Starter, monthly | month | 200.00 | `ppr_01m9jhrgdbebatwnny1v578kpp` |
| Wakeelk Starter, annual | year | 2,280.00 | `ppr_01m9jhrgdbm80whdp1xf2c69z1` |
| Wakeelk Business, monthly | month | 400.00 | `ppr_01m9jhrgdbmxvd15kgm7xbp2z6` |
| Wakeelk Business, annual | year | 4,560.00 | `ppr_01m9jhrgdbkpcd1jz81qyqnww7` |
| Wakeelk Agency, monthly | month | 600.00 | `ppr_01m9jhrgdb8zk4j20h7tsyrspg` |
| Wakeelk Agency, annual | year | 6,840.00 | `ppr_01m9jhrgdbd2yhxjg9qj81nts7` |

A checkout is refused unless the product has exactly one live fixed price equal to the catalogue's amount and currency, and the same interval. **When a price changes in the Back Office** (a new plan version), create a new product with the new version's `planPriceId` and archive the old one. Existing subscribers keep renewing on the old product.

## Going live (owner, once)

1. **Polar organization review.** In polar.sh, complete the organization details, connect the payout account (Stripe Connect Express; an Egyptian bank account in EGP) and submit for review. Production checkouts are blocked until Polar approves.
2. **Access token.** Polar → Settings → Access tokens → create an organization token with `checkouts:write`, `customer_sessions:write`, `products:read`, `orders:read`, `orders:write`, `customers:write` and `subscriptions:read`. Do not paste it anywhere but Railway.
3. **Webhook endpoint.** Polar → Settings → Webhooks → add endpoint:
   - URL: `https://api.wakeelk.org/v1/billing/polar/webhook`
   - Format: raw
   - Events: every `subscription.*` event, plus `order.paid` (stored only, useful for support)
   - Copy the signing secret (`whsec_…`).
4. **Railway variables** on the `api` service (not the worker):
   - `POLAR_ACCESS_TOKEN` = the token
   - `POLAR_WEBHOOK_SECRET` = the `whsec_…` secret
   - `POLAR_ENVIRONMENT` = `production`
   Then redeploy or restart the api (`railway redeploy -s api -y`): variables alone are not picked up.
5. **Check.** The api logs `payments through polar enabled` with `enabled: true`. In the Studio, Settings → Billing shows the plans with active buttons for the owner.
6. **Migration.** `0039_polar_billing.sql` must be applied before the api that reads it is released (migrate → api → studio).

## When something goes wrong

- **"polar event not applied" in the api logs** (error level). Someone may have paid without getting their plan. The event is in `billing_events` with an `error_code` and no `processed_at`:
  ```sql
  select webhook_id, event_type, error_code, received_at from billing_events
  where processed_at is null order by received_at desc;
  ```
  - `billing_event_unmatched`: the customer's external id is not a workspace, or the product has no matching `planPriceId`. Fix the product metadata or the data, then **redeliver the event from Polar's webhook log** (same `webhook-id`, it runs again).
  - `billing_subscription_active`: the workspace already has a paid subscription. Refund one of them in Polar.
- **"billing differs from polar" in the api logs** (error level, once a day; the `wakeel_billing_drift` gauge counts them by `reason`). The api compares every Polar subscription with `subscriptions` 10 minutes after it starts and then every 24 hours (security audit F-06). It only reads; each line names the Polar subscription id, the workspace and a `kind`:
  - `paid_without_plan`: Polar has a running, paid subscription and we have no row. Find its delivery in Polar's webhook log and redeliver it; if it was unmatched, fix the cause first (as above).
  - `status_differs` / `period_differs`: a later webhook never arrived. Redeliver the newest event for that subscription from Polar's log; the reducer ignores anything older than the row.
  - `missing_in_polar`: we hold a live Polar-paid row Polar does not list. Check the id in Polar; if it is gone, cancel the row in the Back Office with a reason.
  - `unreadable_in_polar`: Polar returned a subscription our parser rejects. Usually an API change: read it in Polar and fix `PolarSubscription` in `packages/contracts`.
  - `event_not_applied`: a stored delivery that never applied (the query above). Reported until it is redelivered successfully.
  - "billing comparison with polar failed": the token lacks `subscriptions:read`, or Polar was down. The next run is a day later; restart the api to run it sooner.
- **Endpoint disabled by Polar.** After 10 failed deliveries in a row Polar disables the endpoint and emails the members. Fix the cause (usually a wrong secret or the api down), re-enable it in Settings → Webhooks, and redeliver the skipped events (kept 90 days).
- **Rotating the webhook secret.** Polar's "Reset secret" invalidates the old one at once. Set the new `POLAR_WEBHOOK_SECRET` and restart the api straight after. Events that fail in between are retried by Polar.
- **A customer cancels.** They do it in Polar's portal (Settings → Billing → Manage billing). The plan keeps working until the period ends, then the workspace returns to free.

## Pay first, then sign up

A visitor can buy from the pricing page without an account (ADR-106 amendment 9). After paying they land on `/billing/welcome`, sign up or sign in, and pick the workspace the plan is for.

- **Paid but never claimed.** Find these with `select id, plan_key, paid_at from checkout_intents where paid_at is not null and claimed_at is null order by paid_at;`. The buyer paid from a browser that holds the claim cookie. If they lost it (different device, cleared cookies), confirm who they are from Polar's order and the email they write from. Then an operator can set the workspace: there is no Back Office action for this yet, so it is a support task.
- **Token scopes.** Checkout and portal need `checkouts:write`, `customer_sessions:write` and `products:read`. The daily comparison needs `subscriptions:read`. Payments and invoices need `orders:read` and `orders:write`. Linking the Polar customer to the workspace after a claim needs `customers:write`; without it the link is skipped and logged, and nothing else breaks.
