-- 0025 agents (ADR-079). Runs as app_migrator.
--
-- Studio v2 agents. A bot's draft is one AgentSpec document with an integer revision (saves replace
-- it when the caller's revision matches, like 0004). A published version stores the spec in
-- bot_versions.definition unchanged.
--
-- The agent runtime is LangGraph: the conversation lives in checkpoints keyed by thread (the
-- conversation id) and namespace. These tables are LangGraph's checkpoint saver, owned by us so they
-- sit under the standard tenant policy and go with their conversation.
--
-- Run events are the v2 trace: what each turn did, step by step, for the Runs screen. Token events
-- are not stored.

create table agent_drafts (
  workspace_id text not null,
  bot_id text primary key,
  rev integer not null check (rev >= 0),
  -- AgentSpec (contracts/agent-spec.ts), parsed with its schema on read and write.
  spec jsonb not null check (jsonb_typeof(spec) = 'object'),
  updated_by text references users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Composite, so a draft can only belong to a bot in its own workspace (foreign keys skip RLS).
  foreign key (bot_id, workspace_id) references bots (id, workspace_id) on delete cascade
);
call app_internal.enable_tenant_rls('agent_drafts');

create table agent_checkpoints (
  workspace_id text not null,
  thread_id text not null,
  checkpoint_ns text not null default '' check (length(checkpoint_ns) <= 500),
  checkpoint_id text not null check (length(checkpoint_id) between 1 and 100),
  parent_checkpoint_id text check (length(parent_checkpoint_id) <= 100),
  -- The serializer's type tag and bytes, as LangGraph's serde produces them.
  checkpoint_type text not null check (length(checkpoint_type) <= 40),
  checkpoint bytea not null,
  metadata_type text not null check (length(metadata_type) <= 40),
  metadata bytea not null,
  created_at timestamptz not null default now(),
  primary key (workspace_id, thread_id, checkpoint_ns, checkpoint_id),
  foreign key (thread_id, workspace_id) references conversations (id, workspace_id) on delete cascade
);
call app_internal.enable_tenant_rls('agent_checkpoints');

create table agent_checkpoint_writes (
  workspace_id text not null,
  thread_id text not null,
  checkpoint_ns text not null default '' check (length(checkpoint_ns) <= 500),
  checkpoint_id text not null check (length(checkpoint_id) between 1 and 100),
  task_id text not null check (length(task_id) between 1 and 200),
  task_path text not null default '' check (length(task_path) <= 500),
  idx integer not null,
  channel text not null check (length(channel) between 1 and 200),
  value_type text not null check (length(value_type) <= 40),
  value bytea not null,
  primary key (workspace_id, thread_id, checkpoint_ns, checkpoint_id, task_id, idx),
  foreign key (thread_id, workspace_id) references conversations (id, workspace_id) on delete cascade
);
call app_internal.enable_tenant_rls('agent_checkpoint_writes');

create table agent_events (
  workspace_id text not null,
  bot_id text not null,
  conversation_id text not null,
  turn_id text not null check (turn_id ~ '^turn_[0-9a-hjkmnp-tv-z]{26}$'),
  seq integer not null check (seq >= 0),
  type text not null check (length(type) between 1 and 40),
  -- AgentRunEvent (contracts/agent-run.ts), parsed with its schema on read and write.
  event jsonb not null check (jsonb_typeof(event) = 'object'),
  at timestamptz not null,
  primary key (turn_id, seq),
  foreign key (conversation_id, workspace_id) references conversations (id, workspace_id) on delete cascade
);
call app_internal.enable_tenant_rls('agent_events');
create index agent_events_bot_at_idx on agent_events (workspace_id, bot_id, at desc);
create index agent_events_conversation_idx on agent_events (conversation_id, turn_id, seq);
