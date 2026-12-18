-- 0045 Integration connections (ADR-120 §1, §1a). Runs as app_migrator.
--
-- An account of a third-party system (Odoo) linked once per workspace and
-- used by connector cards. The customer brings the credentials; they are one JSON object sealed with
-- the platform keyring (packages/db/src/crypto.ts) and bound to the row by the AAD
-- `integration_connections:<workspace>:<id>`, so a copied ciphertext opens nowhere else. Settings
-- hold the Odoo instance address, database, and login.
--
-- Safety: additive.

create table integration_connections (
  id text primary key check (id ~ '^int_[0-9a-hjkmnp-tv-z]{26}$'),
  workspace_id text not null references workspaces (id) on delete cascade,
  provider text not null check (provider = 'odoo'),
  name text not null check (length(name) between 1 and 80),
  settings jsonb not null default '{}' check (jsonb_typeof(settings) = 'object'),
  secrets_ciphertext bytea not null,
  secrets_key_version integer not null check (secrets_key_version >= 1),
  status text not null default 'connected' check (status in ('connected', 'error', 'expired')),
  status_detail text check (length(status_detail) <= 500),
  last_checked_at timestamptz,
  revision integer not null default 0 check (revision >= 0),
  created_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, workspace_id)
);
call app_internal.enable_tenant_rls('integration_connections');
create unique index integration_connections_name_key on integration_connections (workspace_id, lower(name));
create index integration_connections_ws_idx on integration_connections (workspace_id, provider, created_at);
