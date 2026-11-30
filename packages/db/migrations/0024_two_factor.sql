-- 0024 two-factor authentication (ADR-066 §D). Runs as app_migrator.
--
-- Adds TOTP and backup codes for an account, through better-auth's two-factor plugin.
--
-- Platform tables, like users, sessions and accounts: an enrolment belongs to a person, not to a
-- workspace, so there is no workspace_id and no RLS. Adding RLS here would be wrong, not merely
-- unnecessary — the row must be readable while signing in, before any workspace is chosen.
--
-- Safety: both statements are additive. The new column has a default, so existing rows are
-- unaffected and no rewrite of users is required beyond the default fill. Nothing is dropped or
-- renamed, so rolling back is dropping the table and the column.

-- Whether this account has completed enrolment. better-auth sets it; nothing else writes it.
alter table users
  add column two_factor_enabled boolean not null default false;

create table two_factors (
  id text primary key check (id ~ '^tfa_[0-9a-hjkmnp-tv-z]{26}$'),
  user_id text not null references users (id) on delete cascade,
  -- The TOTP shared secret, as better-auth stores it. Never returned by any endpoint: the schema
  -- marks both of these `returned: false`, and no route of ours selects them.
  secret text not null,
  -- Recovery codes, hashed by better-auth before they arrive here. The plaintext is shown to the
  -- person once, at enrolment, and is not recoverable afterwards by design.
  backup_codes text not null,
  -- The plugin marks an enrolment verified once a real code has been produced from it.
  verified boolean not null default true,
  -- Lockout after repeated wrong codes: the plugin counts failures and sets a cooling-off time,
  -- which is what stops a six-digit code being brute-forced.
  failed_verification_count integer not null default 0,
  locked_until timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- One enrolment per account, which also serves the lookup by user during a sign-in challenge.
create unique index two_factors_user_id_key on two_factors (user_id);

-- The plugin looks an enrolment up by secret during verification.
create index two_factors_secret_idx on two_factors (secret);

-- No grant statement: 0001 sets default privileges for tables app_migrator creates in public, so
-- app_rw already has them. An explicit grant here would only drift from that.
