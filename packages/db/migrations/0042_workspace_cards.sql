-- ADR-117. A published card is an immutable version in its workspace.
create table workspace_card_versions (
  workspace_id text not null references workspaces (id) on delete cascade,
  id text not null,
  version integer not null check (version >= 1),
  tool_name text not null,
  definition jsonb not null,
  published_at timestamptz not null default now(),
  primary key (workspace_id, id, version),
  unique (workspace_id, tool_name, version)
);
call app_internal.enable_tenant_rls('workspace_card_versions');
-- Read and insert are the only application operations on a published version.
revoke update, delete on workspace_card_versions from app_rw;
