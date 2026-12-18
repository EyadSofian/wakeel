-- ADR-121: durably claim the write before sending a provider request.
create table connector_write_receipts (
  workspace_id text not null references workspaces (id) on delete cascade,
  call_key text not null check (length(call_key) between 1 and 256),
  fingerprint text not null check (fingerprint ~ '^[a-f0-9]{64}$'),
  confirmed boolean not null default false,
  result jsonb,
  started_at timestamptz not null default now(),
  primary key (workspace_id, call_key),
  check (confirmed = (result is not null))
);

-- A model may assign a new call id to the same write after a timeout.
create unique index connector_write_unresolved_idx
  on connector_write_receipts (workspace_id, fingerprint)
  where not confirmed;

call app_internal.enable_tenant_rls('connector_write_receipts');
