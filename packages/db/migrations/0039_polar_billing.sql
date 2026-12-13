-- 0039 Paying through Polar (ADR-106). Runs as app_migrator.
--
-- Subscriptions: a row Polar's webhook writes is the same row an administrator writes (ADR-098 §4),
-- marked with its provider. `provider is null` is an administrator's subscription, as before; a
-- `polar` row carries Polar's subscription id, the newest Polar state applied to it (the high-water
-- mark that makes out-of-order webhooks harmless), and whether the customer has cancelled at the
-- period end.
--
-- billing_events: every webhook Polar delivers, keyed by its `webhook-id` header, which Polar keeps
-- on every retry and redelivery. A platform table like `subscriptions`: a webhook arrives before
-- anything says which workspace it is for, so there is nothing to scope it to. Only the webhook
-- route reads or writes it. `payload` holds the customer's email, so it is never logged or returned.
--
-- Safety: additive. Existing subscriptions get `provider = null` and `cancel_at_period_end = false`,
-- which is what they are.

alter table subscriptions
  add column provider text check (provider in ('polar')),
  add column provider_subscription_id text,
  add column provider_modified_at timestamptz,
  add column cancel_at_period_end boolean not null default false,
  add constraint subscriptions_provider_fields check (
    (provider is null and provider_subscription_id is null and provider_modified_at is null)
    or (provider is not null and provider_subscription_id is not null and provider_modified_at is not null)
  );

create unique index subscriptions_provider_subscription_idx
  on subscriptions (provider, provider_subscription_id)
  where provider is not null;

create table billing_events (
  webhook_id text primary key check (length(webhook_id) between 1 and 200),
  provider text not null check (provider in ('polar')),
  event_type text not null check (length(event_type) between 1 and 100),
  event_at timestamptz not null,
  received_at timestamptz not null default now(),
  payload jsonb not null,
  processed_at timestamptz,
  error_code text check (error_code is null or error_code ~ '^[a-z][a-z0-9_]{0,63}$')
);

create index billing_events_unprocessed_idx on billing_events (received_at) where processed_at is null;
