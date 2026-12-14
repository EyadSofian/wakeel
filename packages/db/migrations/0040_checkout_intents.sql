-- 0040 Pay first, then sign up (ADR-077 §6, ADR-106). Runs as app_migrator.
--
-- checkout_intents: a checkout opened from the public pricing page, before anyone has signed in.
-- The api mints an id and a secret; the secret goes to the buyer's browser in an HttpOnly cookie and
-- is stored here only as a SHA-256 hash. Polar carries the id in the checkout's metadata. When
-- Polar's signed webhook reports the paid subscription, its state is held on the intent until the
-- buyer signs in and claims it for a workspace they own. The buyer's email is never the credential.
-- A platform table: a guest checkout happens before any workspace exists, so there is nothing to
-- scope it to. Only the billing routes read or write it.
--
-- subscriptions.provider_customer_id: Polar's customer id. A pay-first buyer's Polar customer has no
-- external id, so the portal, the order list and later webhooks find it by this instead.
--
-- Safety: additive.

create table checkout_intents (
  id text primary key check (id ~ '^cki_[0-9a-hjkmnp-tv-z]{26}$'),
  secret_hash text not null check (secret_hash ~ '^[0-9a-f]{64}$'),
  plan_key text not null check (plan_key ~ '^[a-z][a-z0-9_]{0,31}$'),
  plan_version integer not null check (plan_version >= 1),
  interval text not null check (interval in ('monthly', 'annual')),
  plan_price_id text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  -- Filled by the webhook once Polar reports the subscription.
  provider_subscription_id text unique,
  provider_customer_id text,
  provider_modified_at timestamptz,
  subscription_payload jsonb,
  paid_at timestamptz,
  -- Filled by the claim.
  claimed_at timestamptz,
  claimed_by text references users (id) on delete set null,
  -- Not `workspace_id`: in this repository that name means a tenant row under RLS (ADR-098 §4).
  claimed_workspace_id text references workspaces (id) on delete set null,
  check (expires_at > created_at),
  check ((provider_subscription_id is null) = (paid_at is null)),
  -- Nothing is claimed before Polar has reported the payment.
  check (claimed_at is null or paid_at is not null)
);

create index checkout_intents_unclaimed_idx on checkout_intents (paid_at) where claimed_at is null;

alter table subscriptions add column provider_customer_id text;
