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
2. **Access token.** Polar → Settings → Access tokens → create an organization token with `checkouts:write`, `customer_sessions:write` and `products:read`. Do not paste it anywhere but Railway.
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
- **Endpoint disabled by Polar.** After 10 failed deliveries in a row Polar disables the endpoint and emails the members. Fix the cause (usually a wrong secret or the api down), re-enable it in Settings → Webhooks, and redeliver the skipped events (kept 90 days).
- **Rotating the webhook secret.** Polar's "Reset secret" invalidates the old one at once. Set the new `POLAR_WEBHOOK_SECRET` and restart the api straight after. Events that fail in between are retried by Polar.
- **A customer cancels.** They do it in Polar's portal (Settings → Billing → Manage billing). The plan keeps working until the period ends, then the workspace returns to free.

## Promotion codes

Polar's checkout shows a discount-code field. Create codes in Polar (Products → Discounts, or `polar discounts create`), always limited to the products and the number of uses you mean. A code lowers what Polar charges; the plan the workspace gets is still the product's plan. The owner's end-to-end test on 2026-12-14 used a single-use code that took Starter's first month to $1.
