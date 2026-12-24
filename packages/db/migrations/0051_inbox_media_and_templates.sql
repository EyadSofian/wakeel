-- 0051 Inbox files both ways, reading them for the agent, and WhatsApp templates (ADR-133). Runs as
-- app_migrator.
--
-- Safety: additive. `message_id` becomes optional because a file is uploaded before the reply that
-- carries it exists; a row then names its thread instead. No row is rewritten: every new column is
-- nullable or has a constant default. Attachments left `pending` by the first release become due and
-- are fetched, or fail visibly when the provider's copy has expired (WhatsApp keeps it seven days).

alter table inbox_attachments
  alter column message_id drop not null,
  add column thread_id text,
  add column uploaded_by text,
  -- A direct provider link (Messenger, Instagram, custom), fetched through egress. Never returned.
  add column provider_url text check (length(provider_url) <= 4096),
  -- Why a file was not stored: a code the Studio words.
  add column error_code text check (length(error_code) <= 100),
  -- What a reader saw or heard in it, as given to the agent. User content.
  add column understanding text check (length(understanding) <= 8000),
  add column attempts integer not null default 0 check (attempts >= 0),
  add column next_attempt_at timestamptz not null default now(),
  add column lease_until timestamptz,
  -- Set once nothing more will happen to it: stored and read, or given up.
  add column processed_at timestamptz,
  add constraint inbox_attachments_place_check check (message_id is not null or thread_id is not null),
  add constraint inbox_attachments_thread_fkey foreign key (thread_id, workspace_id)
    references inbox_threads (id, workspace_id) on delete cascade,
  add constraint inbox_attachments_uploader_fkey foreign key (uploaded_by, workspace_id)
    references memberships (id, workspace_id) on delete set null (uploaded_by);
create index inbox_attachments_due_idx on inbox_attachments (next_attempt_at)
  where status = 'pending' and message_id is not null;
create index inbox_attachments_file_idx on inbox_attachments (file_id) where file_id is not null;

-- A message the agent has not been given yet, because a file in it (or in an earlier one) is still
-- being read. The time is when to stop waiting.
alter table inbox_messages add column agent_hold_until timestamptz;
create index inbox_messages_held_idx on inbox_messages (agent_hold_until) where agent_hold_until is not null;
create index files_inbox_media_idx on files (created_at) where purpose = 'inbox_media';

create table message_templates (
  id text primary key check (id ~ '^tmpl_[0-9a-hjkmnp-tv-z]{26}$'),
  workspace_id text not null references workspaces (id) on delete cascade,
  channel_id text not null,
  provider_id text not null check (length(provider_id) between 1 and 100),
  name text not null check (length(name) between 1 and 512),
  language text not null check (length(language) between 2 and 20),
  category text not null check (category in ('marketing', 'utility', 'authentication', 'other')),
  -- The provider's own word, lower case: approved, pending, rejected, paused, disabled...
  status text not null check (length(status) between 1 and 50),
  header text check (length(header) <= 1024),
  body text not null default '' check (length(body) <= 4096),
  footer text check (length(footer) <= 1024),
  buttons jsonb not null default '[]' check (jsonb_typeof(buttons) = 'array'),
  -- The values the body needs, in the order they are sent: [{ "key": "1", "example": "Mona" }].
  variables jsonb not null default '[]' check (jsonb_typeof(variables) = 'array'),
  named boolean not null default false,
  -- Null when Wakeelk can send it; otherwise why not.
  unsupported text check (length(unsupported) <= 100),
  synced_at timestamptz not null default now(),
  unique (id, workspace_id),
  unique (channel_id, name, language),
  foreign key (channel_id, workspace_id) references inbox_channels (id, workspace_id) on delete cascade
);
call app_internal.enable_tenant_rls('message_templates');

-- Voice notes are metered by the time heard (ADR-133 §3). The checks are replaced, not loosened.
alter table usage_events drop constraint usage_events_kind_check;
alter table usage_events add constraint usage_events_kind_check check (kind in ('conversation', 'llm_tokens',
  'embedding_tokens', 'rerank_units', 'code_ms', 'kb_storage_bytes', 'table_rows', 'webhook_deliveries', 'images',
  'audio_ms'));
alter table usage_daily drop constraint usage_daily_kind_check;
alter table usage_daily add constraint usage_daily_kind_check check (kind in ('conversation', 'llm_tokens',
  'embedding_tokens', 'rerank_units', 'code_ms', 'kb_storage_bytes', 'table_rows', 'webhook_deliveries', 'images',
  'audio_ms'));

-- Pre-tenant lookups (ADR-015): ids only -----------------------------------------------------------

grant select (id, workspace_id, message_id, file_id, status, next_attempt_at, lease_until)
  on inbox_attachments to app_lookup;
grant select (workspace_id, thread_id, agent_hold_until) on inbox_messages to app_lookup;
grant select (id, workspace_id, purpose, created_at) on files to app_lookup;

create function lookup.inbox_media_due(p_limit integer)
returns table (attachment_id text, workspace_id text)
language sql stable security definer
set search_path = pg_catalog, public
as $$
  select a.id, a.workspace_id from public.inbox_attachments a
  where a.status = 'pending' and a.message_id is not null and a.next_attempt_at <= now()
    and (a.lease_until is null or a.lease_until < now())
  order by a.next_attempt_at, a.id
  limit p_limit
$$;

-- Threads holding a message past its time: the file's worker died, or never ran.
create function lookup.inbox_holds_due(p_limit integer)
returns table (thread_id text, workspace_id text)
language sql stable security definer
set search_path = pg_catalog, public
as $$
  select m.thread_id, m.workspace_id from public.inbox_messages m
  where m.agent_hold_until is not null and m.agent_hold_until <= now()
  group by m.thread_id, m.workspace_id
  limit p_limit
$$;

-- Inbox files no message carries: uploads never sent, and files whose conversation was deleted.
create function lookup.inbox_files_unused(p_before timestamptz, p_limit integer)
returns table (file_id text, workspace_id text)
language sql stable security definer
set search_path = pg_catalog, public
as $$
  select f.id, f.workspace_id from public.files f
  where f.purpose = 'inbox_media' and f.created_at < p_before
    and not exists (
      select 1 from public.inbox_attachments a where a.file_id = f.id and a.message_id is not null
    )
  order by f.created_at, f.id
  limit p_limit
$$;

revoke all on function lookup.inbox_media_due(integer) from public;
revoke all on function lookup.inbox_holds_due(integer) from public;
revoke all on function lookup.inbox_files_unused(timestamptz, integer) from public;
grant execute on function lookup.inbox_media_due(integer) to app_rw;
grant execute on function lookup.inbox_holds_due(integer) to app_rw;
grant execute on function lookup.inbox_files_unused(timestamptz, integer) to app_rw;

-- Last, as their owner is then no longer us. Owned by the lookup role: under forced RLS a function
-- of the migrator's reads no rows at all.
alter function lookup.inbox_media_due(integer) owner to app_lookup;
alter function lookup.inbox_holds_due(integer) owner to app_lookup;
alter function lookup.inbox_files_unused(timestamptz, integer) owner to app_lookup;
