-- 0044 Cards a workspace made (ADR-116). Runs as app_migrator.
--
-- A card is a tool template: a manifest (name, category, form fields, permissions and one HTTP, MCP
-- or code tool) that agents of the workspace can add from the library. Drafts are private to editors;
-- published cards are offered to every builder in the workspace. Packs are a name on the card.
--
-- Safety: additive.

create table agent_cards (
  id text primary key check (id ~ '^acd_[0-9a-hjkmnp-tv-z]{26}$'),
  workspace_id text not null references workspaces (id) on delete cascade,
  name text not null check (name ~ '^[a-z][a-z0-9_]{1,47}$'),
  category text not null check (category in ('inbox_crm', 'voice', 'media', 'documents', 'ai_knowledge', 'apps_data', 'utilities')),
  pack text check (length(pack) between 2 and 60),
  status text not null default 'draft' check (status in ('draft', 'published')),
  version integer not null default 1 check (version >= 1),
  revision integer not null default 0 check (revision >= 0),
  manifest jsonb not null,
  created_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, workspace_id)
);
call app_internal.enable_tenant_rls('agent_cards');
create unique index agent_cards_name_key on agent_cards (workspace_id, name);
create index agent_cards_ws_idx on agent_cards (workspace_id, category, name);
