-- 0049 Agent e-mails (ADR-130). Runs as app_migrator.
--
-- The customer's own mailbox becomes a connection, and every e-mail an agent causes leaves one row:
-- it caps how many are sent and keeps a staff alert to one per conversation or hand-over. No address
-- and no text is kept here.
--
-- Safety: additive; the provider check only gains a value.

alter table integration_connections
  drop constraint integration_connections_provider_check,
  add constraint integration_connections_provider_check
    check (provider in ('odoo', 'google_sheets', 'zoho_crm', 'email'));

create table agent_emails (
  workspace_id text not null references workspaces (id) on delete cascade,
  send_key text not null check (length(send_key) between 1 and 256),
  conversation_id text not null,
  kind text not null check (kind in ('customer', 'alert')),
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  primary key (workspace_id, send_key),
  foreign key (conversation_id, workspace_id) references conversations (id, workspace_id) on delete cascade
);
create index agent_emails_conversation_idx on agent_emails (conversation_id, created_at);
create index agent_emails_workspace_idx on agent_emails (workspace_id, created_at);
call app_internal.enable_tenant_rls('agent_emails');
