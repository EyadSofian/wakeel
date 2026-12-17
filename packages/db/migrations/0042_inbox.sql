-- 0042 The native inbox (ADR-112 to 114). Runs as app_migrator.
--
-- Contacts are workspace-level. A thread is one identity on one channel and never splits; a cycle is
-- the unit of work inside it (owner, handler, status, clocks, closing note). Messages are immutable
-- with a per-thread `seq`. Outbound sends have their own row with a delivery state, so "it said it
-- sent" is always checkable. Raw webhook bodies are stored before they are acknowledged.
--
-- The agent runtime is not touched: a channel with an agent gets one internal Bridge connection
-- (bridge_connections.kind = 'inbox', no webhook), and the inbox reads its outbox_events in process.
--
-- Safety: additive, except two check constraints that are widened (memberships and invitations gain
-- the `agent` role, files gain the `inbox_media` purpose). Widening never rejects an existing row.

-- Role and file purpose --------------------------------------------------------------------------

alter table memberships drop constraint memberships_role_check;
alter table memberships
  add constraint memberships_role_check check (role in ('owner', 'admin', 'builder', 'agent', 'viewer'));
alter table invitations drop constraint invitations_role_check;
alter table invitations
  add constraint invitations_role_check check (role in ('owner', 'admin', 'builder', 'agent', 'viewer'));
-- Composite foreign keys below need the pair to be unique.
alter table memberships add constraint memberships_id_workspace_key unique (id, workspace_id);

alter table files drop constraint files_purpose_check;
alter table files add constraint files_purpose_check check (purpose in ('kb_source', 'inbox_media'));

alter table bridge_connections
  add column kind text not null default 'external' check (kind in ('external', 'inbox'));

-- Contacts ---------------------------------------------------------------------------------------

create table contacts (
  id text primary key check (id ~ '^ct_[0-9a-hjkmnp-tv-z]{26}$'),
  workspace_id text not null references workspaces (id) on delete cascade,
  display_name text not null check (length(display_name) between 1 and 200),
  phone_e164 text check (phone_e164 ~ '^\+[1-9][0-9]{6,14}$'),
  email text check (length(email) <= 254),
  language text not null default 'ar' check (language in ('ar', 'en')),
  owner_member_id text,
  -- { "<channel kind>": "granted" | "unknown" | "opted_out" } (ADR-113 §5).
  consent jsonb not null default '{}' check (jsonb_typeof(consent) = 'object'),
  custom_fields jsonb not null default '{}' check (jsonb_typeof(custom_fields) = 'object'),
  status text not null default 'active' check (status in ('active', 'archived')),
  -- Normalised name, phone and email, written by the api with the one shared normaliser
  -- (CLAUDE.md §11): the same function at write time and at query time.
  search_text text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, workspace_id),
  foreign key (owner_member_id, workspace_id) references memberships (id, workspace_id) on delete set null (owner_member_id)
);
call app_internal.enable_tenant_rls('contacts');
create unique index contacts_phone_key on contacts (workspace_id, phone_e164) where phone_e164 is not null;
create index contacts_activity_idx on contacts (workspace_id, created_at desc, id desc);
create index contacts_search_idx on contacts using gin (search_text gin_trgm_ops);

-- Channels ---------------------------------------------------------------------------------------

create table inbox_channels (
  id text primary key check (id ~ '^chn_[0-9a-hjkmnp-tv-z]{26}$'),
  workspace_id text not null references workspaces (id) on delete cascade,
  kind text not null check (kind in ('web_chat', 'simulator', 'whatsapp', 'messenger', 'instagram', 'telegram', 'email', 'custom')),
  name text not null check (length(name) between 1 and 100),
  status text not null default 'active' check (status in ('active', 'paused', 'disconnected')),
  health text not null default 'unknown' check (health in ('unknown', 'healthy', 'warning', 'error')),
  health_detail text check (length(health_detail) <= 500),
  bot_id text,
  bridge_connection_id text,
  -- Public provider settings (page id, phone number id, allowed origins). Never a secret.
  settings jsonb not null default '{}' check (jsonb_typeof(settings) = 'object'),
  -- Provider secrets as one JSON object sealed with the platform keyring (packages/db/src/crypto.ts),
  -- bound to the row by the AAD `inbox_channels:<workspace>:<id>`. Null until set.
  secrets_ciphertext bytea,
  secrets_key_version integer check (secrets_key_version >= 1),
  last_received_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, workspace_id),
  check ((secrets_ciphertext is null) = (secrets_key_version is null)),
  foreign key (bot_id, workspace_id) references bots (id, workspace_id) on delete set null (bot_id),
  foreign key (bridge_connection_id, workspace_id) references bridge_connections (id, workspace_id) on delete set null (bridge_connection_id)
);
call app_internal.enable_tenant_rls('inbox_channels');
create index inbox_channels_ws_idx on inbox_channels (workspace_id, created_at, id);

create table channel_identities (
  id text primary key check (id ~ '^cid_[0-9a-hjkmnp-tv-z]{26}$'),
  workspace_id text not null references workspaces (id) on delete cascade,
  channel_id text not null,
  -- The provider's own id for the customer: a wa_id, PSID, IGSID, chat id, visitor id, address.
  external_id text not null check (length(external_id) between 1 and 255),
  bsuid text check (length(bsuid) <= 255),
  phone_e164 text check (phone_e164 ~ '^\+[1-9][0-9]{6,14}$'),
  username text check (length(username) <= 255),
  email text check (length(email) <= 254),
  display_name text check (length(display_name) <= 200),
  -- Null until matched. Matching is exact phone or email supplied by the provider, never a name.
  contact_id text,
  -- Normalised name, phone and address for the inbox search, written with the contact's normaliser.
  search_text text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, workspace_id),
  unique (channel_id, external_id),
  foreign key (channel_id, workspace_id) references inbox_channels (id, workspace_id) on delete cascade,
  foreign key (contact_id, workspace_id) references contacts (id, workspace_id) on delete set null (contact_id)
);
call app_internal.enable_tenant_rls('channel_identities');
create index channel_identities_contact_idx on channel_identities (contact_id) where contact_id is not null;
create index channel_identities_search_idx on channel_identities using gin (search_text gin_trgm_ops);

-- Threads and cycles -----------------------------------------------------------------------------

create table inbox_threads (
  id text primary key check (id ~ '^thr_[0-9a-hjkmnp-tv-z]{26}$'),
  workspace_id text not null references workspaces (id) on delete cascade,
  channel_id text not null,
  identity_id text not null,
  -- Next per-thread message sequence, from 1. A new message takes it under the thread row lock.
  next_seq bigint not null default 1 check (next_seq >= 1),
  last_message_at timestamptz,
  last_inbound_at timestamptz,
  last_direction text check (last_direction in ('inbound', 'outbound')),
  preview text check (length(preview) <= 300),
  -- The mirrored runtime conversation while the agent answers (ADR-113 §1), and how much of its
  -- outbox has been turned into messages.
  agent_conversation_id text,
  agent_out_seq bigint not null default 0 check (agent_out_seq >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, workspace_id),
  unique (channel_id, identity_id),
  foreign key (channel_id, workspace_id) references inbox_channels (id, workspace_id) on delete cascade,
  foreign key (identity_id, workspace_id) references channel_identities (id, workspace_id) on delete cascade,
  foreign key (agent_conversation_id, workspace_id) references conversations (id, workspace_id) on delete set null (agent_conversation_id)
);
call app_internal.enable_tenant_rls('inbox_threads');
create index inbox_threads_activity_idx on inbox_threads (workspace_id, last_message_at desc nulls last, id desc);

create table thread_cycles (
  id text primary key check (id ~ '^cyc_[0-9a-hjkmnp-tv-z]{26}$'),
  workspace_id text not null references workspaces (id) on delete cascade,
  thread_id text not null,
  status text not null default 'open' check (status in ('open', 'pending', 'snoozed', 'resolved')),
  handler text not null default 'unassigned' check (handler in ('unassigned', 'member', 'ai')),
  owner_member_id text,
  -- Set when a person replied, claimed or took over; cleared only by "Resume AI" (ADR-113 §3).
  ai_paused boolean not null default false,
  opened_at timestamptz not null default now(),
  first_response_at timestamptz,
  first_human_reply_at timestamptz,
  snoozed_until timestamptz,
  snooze_until_reply boolean not null default false,
  resolved_at timestamptz,
  resolved_by_member_id text,
  resolved_by_system boolean not null default false,
  closing_category text check (closing_category in ('resolved', 'won', 'booked', 'not_interested', 'support', 'spam', 'other')),
  closing_summary text check (length(closing_summary) <= 1000),
  updated_at timestamptz not null default now(),
  unique (id, workspace_id),
  check ((status = 'resolved') = (resolved_at is not null)),
  check (handler <> 'member' or owner_member_id is not null),
  foreign key (thread_id, workspace_id) references inbox_threads (id, workspace_id) on delete cascade,
  foreign key (owner_member_id, workspace_id) references memberships (id, workspace_id) on delete set null (owner_member_id),
  foreign key (resolved_by_member_id, workspace_id) references memberships (id, workspace_id) on delete set null (resolved_by_member_id)
);
call app_internal.enable_tenant_rls('thread_cycles');
-- At most one unresolved cycle per thread.
create unique index thread_cycles_one_live_key on thread_cycles (thread_id) where status <> 'resolved';
create index thread_cycles_view_idx on thread_cycles (workspace_id, status, handler, owner_member_id);
create index thread_cycles_snooze_idx on thread_cycles (snoozed_until) where status = 'snoozed';

-- Messages ---------------------------------------------------------------------------------------

create table inbox_messages (
  id text primary key check (id ~ '^imsg_[0-9a-hjkmnp-tv-z]{26}$'),
  workspace_id text not null references workspaces (id) on delete cascade,
  thread_id text not null,
  channel_id text not null,
  cycle_id text,
  seq bigint not null check (seq >= 1),
  direction text not null check (direction in ('inbound', 'outbound')),
  author_type text not null check (author_type in ('customer', 'member', 'agent', 'automation', 'business_app', 'system')),
  author_member_id text,
  kind text not null check (kind in ('text', 'image', 'video', 'audio', 'file', 'location', 'reaction', 'interactive', 'template', 'system')),
  body text check (length(body) <= 20000),
  reply_to_id text,
  -- The provider's id, to de-duplicate a replayed webhook. Null for messages we have not sent yet.
  provider_message_id text check (length(provider_message_id) <= 512),
  -- Kind-specific extras (location, interactive payload, template name, referral).
  payload jsonb not null default '{}' check (jsonb_typeof(payload) = 'object'),
  created_at timestamptz not null default now(),
  unique (id, workspace_id),
  unique (thread_id, seq),
  foreign key (thread_id, workspace_id) references inbox_threads (id, workspace_id) on delete cascade,
  foreign key (channel_id, workspace_id) references inbox_channels (id, workspace_id) on delete cascade,
  foreign key (cycle_id, workspace_id) references thread_cycles (id, workspace_id) on delete set null (cycle_id),
  foreign key (author_member_id, workspace_id) references memberships (id, workspace_id) on delete set null (author_member_id)
);
call app_internal.enable_tenant_rls('inbox_messages');
create unique index inbox_messages_provider_key on inbox_messages (channel_id, provider_message_id)
  where provider_message_id is not null;
create index inbox_messages_body_idx on inbox_messages using gin (body gin_trgm_ops);

create table outbound_messages (
  id text primary key check (id ~ '^iout_[0-9a-hjkmnp-tv-z]{26}$'),
  workspace_id text not null references workspaces (id) on delete cascade,
  message_id text not null,
  thread_id text not null,
  channel_id text not null,
  source text not null check (source in ('member', 'agent', 'automation')),
  -- Idempotency (ADR-113 §4): a double click or a retried request is the same send.
  client_key text not null check (length(client_key) between 8 and 100),
  state text not null default 'queued'
    check (state in ('queued', 'sending', 'sent', 'delivered', 'read', 'failed', 'unknown', 'cancelled')),
  error_code text check (length(error_code) <= 100),
  error_detail text check (length(error_detail) <= 1000),
  provider_message_id text check (length(provider_message_id) <= 512),
  attempts integer not null default 0 check (attempts >= 0),
  next_attempt_at timestamptz not null default now(),
  lease_owner text check (length(lease_owner) <= 200),
  lease_until timestamptz,
  lease_epoch bigint not null default 0 check (lease_epoch >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, workspace_id),
  unique (message_id),
  unique (thread_id, client_key),
  foreign key (message_id, workspace_id) references inbox_messages (id, workspace_id) on delete cascade,
  foreign key (thread_id, workspace_id) references inbox_threads (id, workspace_id) on delete cascade
);
call app_internal.enable_tenant_rls('outbound_messages');
create index outbound_messages_due_idx on outbound_messages (next_attempt_at) where state in ('queued', 'sending');
create index outbound_messages_failed_idx on outbound_messages (workspace_id, thread_id) where state in ('failed', 'unknown');

create table inbox_attachments (
  id text primary key check (id ~ '^iatt_[0-9a-hjkmnp-tv-z]{26}$'),
  workspace_id text not null references workspaces (id) on delete cascade,
  message_id text not null,
  file_id text,
  file_name text check (length(file_name) <= 255),
  mime_type text not null check (length(mime_type) between 3 and 255),
  size_bytes bigint check (size_bytes >= 0),
  -- The provider's media id, fetched when the message is processed because provider links expire.
  provider_media_id text check (length(provider_media_id) <= 512),
  status text not null default 'pending' check (status in ('pending', 'stored', 'failed', 'too_large')),
  created_at timestamptz not null default now(),
  unique (id, workspace_id),
  foreign key (message_id, workspace_id) references inbox_messages (id, workspace_id) on delete cascade,
  foreign key (file_id, workspace_id) references files (id, workspace_id) on delete set null (file_id)
);
call app_internal.enable_tenant_rls('inbox_attachments');
create index inbox_attachments_message_idx on inbox_attachments (message_id);

-- Notes, ownership, read state -----------------------------------------------------------------

create table internal_notes (
  id text primary key check (id ~ '^inote_[0-9a-hjkmnp-tv-z]{26}$'),
  workspace_id text not null references workspaces (id) on delete cascade,
  thread_id text not null,
  author_member_id text not null,
  body text not null check (length(body) between 1 and 4096),
  mentions text[] not null default '{}',
  created_at timestamptz not null default now(),
  unique (id, workspace_id),
  foreign key (thread_id, workspace_id) references inbox_threads (id, workspace_id) on delete cascade,
  foreign key (author_member_id, workspace_id) references memberships (id, workspace_id) on delete cascade
);
call app_internal.enable_tenant_rls('internal_notes');
create index internal_notes_thread_idx on internal_notes (thread_id, created_at, id);

create table ownership_changes (
  id text primary key check (id ~ '^own_[0-9a-hjkmnp-tv-z]{26}$'),
  workspace_id text not null references workspaces (id) on delete cascade,
  cycle_id text not null,
  from_member_id text,
  to_member_id text,
  from_handler text not null check (from_handler in ('unassigned', 'member', 'ai')),
  to_handler text not null check (to_handler in ('unassigned', 'member', 'ai')),
  reason text not null check (reason in ('opened', 'claim', 'assign', 'takeover', 'release', 'handoff', 'routing', 'resume_ai', 'reply', 'resolve')),
  actor_member_id text,
  created_at timestamptz not null default now(),
  foreign key (cycle_id, workspace_id) references thread_cycles (id, workspace_id) on delete cascade
);
call app_internal.enable_tenant_rls('ownership_changes');
create index ownership_changes_cycle_idx on ownership_changes (cycle_id, created_at);

create table thread_read_states (
  thread_id text not null,
  member_id text not null,
  workspace_id text not null references workspaces (id) on delete cascade,
  last_read_seq bigint not null default 0 check (last_read_seq >= 0),
  updated_at timestamptz not null default now(),
  primary key (thread_id, member_id),
  foreign key (thread_id, workspace_id) references inbox_threads (id, workspace_id) on delete cascade,
  foreign key (member_id, workspace_id) references memberships (id, workspace_id) on delete cascade
);
call app_internal.enable_tenant_rls('thread_read_states');

-- Webhook receipts -------------------------------------------------------------------------------

-- A verified provider body, stored before the provider is answered (ADR-114 §2). The hash makes a
-- replay a no-op; a failed receipt keeps its code and attempt count and shows in the channel health.
create table channel_receipts (
  id text primary key check (id ~ '^rcp_[0-9a-hjkmnp-tv-z]{26}$'),
  workspace_id text not null references workspaces (id) on delete cascade,
  channel_id text not null,
  payload_hash text not null check (payload_hash ~ '^[0-9a-f]{64}$'),
  body text not null check (length(body) <= 1048576),
  status text not null default 'pending' check (status in ('pending', 'processing', 'processed', 'failed')),
  attempts integer not null default 0 check (attempts >= 0),
  error_code text check (length(error_code) <= 100),
  lease_until timestamptz,
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  unique (channel_id, payload_hash),
  foreign key (channel_id, workspace_id) references inbox_channels (id, workspace_id) on delete cascade
);
call app_internal.enable_tenant_rls('channel_receipts');
create index channel_receipts_due_idx on channel_receipts (received_at) where status in ('pending', 'processing');

-- Pre-tenant lookups (ADR-015 pattern) -----------------------------------------------------------
-- The channel intake knows only a channel id from the URL; the workers know only what is due. Each
-- function returns ids and the few columns it needs, runs as app_lookup, and is granted to app_rw.

grant select (id, workspace_id) on inbox_channels to app_lookup;
grant select (id, workspace_id, status, lease_until, received_at) on channel_receipts to app_lookup;
grant select (id, workspace_id, state, next_attempt_at, lease_until) on outbound_messages to app_lookup;
grant select (id, workspace_id, agent_conversation_id, agent_out_seq) on inbox_threads to app_lookup;
grant select (conversation_id, seq) on outbox_events to app_lookup;
grant select (id, workspace_id, status, snoozed_until) on thread_cycles to app_lookup;

-- Ids only (ADR-015): the caller reads the channel's kind and status inside withWorkspace.
create function lookup.channel_by_id(p_channel_id text)
returns table (channel_id text, workspace_id text)
language sql stable security definer
set search_path = pg_catalog, public
as $$
  select c.id, c.workspace_id from public.inbox_channels c where c.id = p_channel_id
$$;

create function lookup.receipts_due(p_limit integer)
returns table (receipt_id text, workspace_id text)
language sql stable security definer
set search_path = pg_catalog, public
as $$
  select r.id, r.workspace_id from public.channel_receipts r
  where r.status in ('pending', 'processing') and (r.lease_until is null or r.lease_until < now())
  order by r.received_at, r.id
  limit p_limit
$$;

create function lookup.outbound_due(p_limit integer)
returns table (outbound_id text, workspace_id text)
language sql stable security definer
set search_path = pg_catalog, public
as $$
  select o.id, o.workspace_id from public.outbound_messages o
  where o.state in ('queued', 'sending') and o.next_attempt_at <= now()
    and (o.lease_until is null or o.lease_until < now())
  order by o.next_attempt_at, o.id
  limit p_limit
$$;

-- Threads whose agent has said something the inbox has not turned into a message yet.
create function lookup.threads_with_agent_output(p_limit integer)
returns table (thread_id text, workspace_id text)
language sql stable security definer
set search_path = pg_catalog, public
as $$
  select distinct t.id, t.workspace_id from public.inbox_threads t
  join public.outbox_events e on e.conversation_id = t.agent_conversation_id and e.seq > t.agent_out_seq
  where t.agent_conversation_id is not null
  limit p_limit
$$;

-- The thread an agent conversation answers, for the turn that just finished.
create function lookup.thread_of_agent_conversation(p_conversation_id text)
returns table (thread_id text, workspace_id text)
language sql stable security definer
set search_path = pg_catalog, public
as $$
  select t.id, t.workspace_id from public.inbox_threads t where t.agent_conversation_id = p_conversation_id
$$;

create function lookup.snoozes_due(p_limit integer)
returns table (cycle_id text, workspace_id text)
language sql stable security definer
set search_path = pg_catalog, public
as $$
  select c.id, c.workspace_id from public.thread_cycles c
  where c.status = 'snoozed' and c.snoozed_until is not null and c.snoozed_until <= now()
  order by c.snoozed_until, c.id
  limit p_limit
$$;

revoke all on function lookup.channel_by_id(text) from public;
revoke all on function lookup.receipts_due(integer) from public;
revoke all on function lookup.outbound_due(integer) from public;
revoke all on function lookup.threads_with_agent_output(integer) from public;
revoke all on function lookup.snoozes_due(integer) from public;
revoke all on function lookup.thread_of_agent_conversation(text) from public;
grant execute on function lookup.channel_by_id(text) to app_rw;
grant execute on function lookup.receipts_due(integer) to app_rw;
grant execute on function lookup.outbound_due(integer) to app_rw;
grant execute on function lookup.threads_with_agent_output(integer) to app_rw;
grant execute on function lookup.snoozes_due(integer) to app_rw;
grant execute on function lookup.thread_of_agent_conversation(text) to app_rw;

alter function lookup.channel_by_id(text) owner to app_lookup;
alter function lookup.receipts_due(integer) owner to app_lookup;
alter function lookup.outbound_due(integer) owner to app_lookup;
alter function lookup.threads_with_agent_output(integer) owner to app_lookup;
alter function lookup.snoozes_due(integer) owner to app_lookup;
alter function lookup.thread_of_agent_conversation(text) owner to app_lookup;
