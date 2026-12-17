-- 0043 The CRM and tasks (ADR-115). Runs as app_migrator.
--
-- Companies, labels, custom field definitions, pipelines with their stages, structured lost reasons,
-- deals with line items, an append-only stage history and notes, and tasks with reminders. Rules
-- ported from Avenor's Crm module as concepts. Amounts are integer minor units, capped by one shared
-- check; stages are archived, never deleted; history stores stage names as they were.
--
-- Safety: additive (a new column on contacts).

alter table contacts add column company_id text;

create table companies (
  id text primary key check (id ~ '^co_[0-9a-hjkmnp-tv-z]{26}$'),
  workspace_id text not null references workspaces (id) on delete cascade,
  name text not null check (length(name) between 1 and 200),
  domain text check (length(domain) <= 200),
  industry text check (length(industry) <= 100),
  city text check (length(city) <= 100),
  country_code text check (country_code ~ '^[A-Z]{2}$'),
  search_text text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, workspace_id)
);
call app_internal.enable_tenant_rls('companies');
create index companies_search_idx on companies using gin (search_text gin_trgm_ops);
create index companies_ws_idx on companies (workspace_id, created_at desc, id desc);
alter table contacts
  add foreign key (company_id, workspace_id) references companies (id, workspace_id) on delete set null (company_id);

create table labels (
  id text primary key check (id ~ '^lbl_[0-9a-hjkmnp-tv-z]{26}$'),
  workspace_id text not null references workspaces (id) on delete cascade,
  name text not null check (length(name) between 1 and 50),
  colour text not null default 'neutral' check (colour in ('neutral', 'accent', 'success', 'warning', 'error', 'info')),
  applies_to text not null default 'both' check (applies_to in ('contact', 'deal', 'both')),
  revision integer not null default 0 check (revision >= 0),
  created_at timestamptz not null default now(),
  unique (id, workspace_id)
);
call app_internal.enable_tenant_rls('labels');
create unique index labels_name_key on labels (workspace_id, lower(name));

create table record_labels (
  workspace_id text not null references workspaces (id) on delete cascade,
  entity text not null check (entity in ('contact', 'deal')),
  record_id text not null,
  label_id text not null,
  primary key (entity, record_id, label_id),
  foreign key (label_id, workspace_id) references labels (id, workspace_id) on delete cascade
);
call app_internal.enable_tenant_rls('record_labels');
create index record_labels_label_idx on record_labels (label_id, entity);

create table custom_field_defs (
  id text primary key check (id ~ '^cfd_[0-9a-hjkmnp-tv-z]{26}$'),
  workspace_id text not null references workspaces (id) on delete cascade,
  entity text not null check (entity in ('contact', 'deal', 'company')),
  key text not null check (key ~ '^[a-z][a-z0-9_]{0,39}$'),
  label text not null check (length(label) between 1 and 80),
  label_ar text check (length(label_ar) <= 80),
  type text not null check (type in ('text', 'number', 'date', 'select', 'boolean')),
  options text[] not null default '{}',
  required boolean not null default false,
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  unique (id, workspace_id),
  unique (workspace_id, entity, key)
);
call app_internal.enable_tenant_rls('custom_field_defs');

-- Pipelines --------------------------------------------------------------------------------------

create table pipelines (
  id text primary key check (id ~ '^pip_[0-9a-hjkmnp-tv-z]{26}$'),
  workspace_id text not null references workspaces (id) on delete cascade,
  name text not null check (length(name) between 1 and 100),
  is_default boolean not null default false,
  archived boolean not null default false,
  revision integer not null default 0 check (revision >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, workspace_id)
);
call app_internal.enable_tenant_rls('pipelines');
create unique index pipelines_one_default_key on pipelines (workspace_id) where is_default and not archived;

create table pipeline_stages (
  id text primary key check (id ~ '^stg_[0-9a-hjkmnp-tv-z]{26}$'),
  workspace_id text not null references workspaces (id) on delete cascade,
  pipeline_id text not null,
  name text not null check (length(name) between 1 and 60),
  name_ar text check (length(name_ar) <= 60),
  kind text not null check (kind in ('open', 'won', 'lost')),
  position integer not null check (position >= 0),
  probability integer check (probability between 0 and 100),
  requirements text[] not null default '{}',
  archived boolean not null default false,
  unique (id, workspace_id),
  unique (id, pipeline_id, workspace_id),
  foreign key (pipeline_id, workspace_id) references pipelines (id, workspace_id) on delete cascade
);
call app_internal.enable_tenant_rls('pipeline_stages');
create index pipeline_stages_pipeline_idx on pipeline_stages (pipeline_id, position);
-- Exactly one Won and one Lost stage per pipeline.
create unique index pipeline_stages_terminal_key on pipeline_stages (pipeline_id, kind) where kind <> 'open';

create table lost_reasons (
  id text primary key check (id ~ '^lrs_[0-9a-hjkmnp-tv-z]{26}$'),
  workspace_id text not null references workspaces (id) on delete cascade,
  code text not null check (code ~ '^[a-z][a-z0-9_]{0,39}$'),
  label text not null check (length(label) between 1 and 80),
  label_ar text not null check (length(label_ar) between 1 and 80),
  active boolean not null default true,
  unique (id, workspace_id),
  unique (workspace_id, code)
);
call app_internal.enable_tenant_rls('lost_reasons');

-- Deals ------------------------------------------------------------------------------------------

create table deals (
  id text primary key check (id ~ '^deal_[0-9a-hjkmnp-tv-z]{26}$'),
  workspace_id text not null references workspaces (id) on delete cascade,
  revision integer not null default 0 check (revision >= 0),
  contact_id text not null,
  company_id text,
  pipeline_id text not null,
  stage_id text not null,
  status text not null default 'open' check (status in ('open', 'won', 'lost')),
  title text not null check (length(title) between 1 and 200),
  value_minor bigint,
  currency text check (currency in ('AED', 'SAR', 'QAR', 'KWD', 'BHD', 'OMR', 'EGP', 'USD', 'EUR', 'GBP')),
  expected_close_on date,
  owner_member_id text not null,
  next_step text check (length(next_step) <= 300),
  next_step_due_at timestamptz,
  no_next_step_reason text check (length(no_next_step_reason) <= 300),
  lost_reason_code text,
  lost_note text check (length(lost_note) <= 1000),
  source_thread_id text,
  custom_fields jsonb not null default '{}' check (jsonb_typeof(custom_fields) = 'object'),
  created_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  closed_at timestamptz,
  unique (id, workspace_id),
  -- One shared cap (ADR-115 §2): the domain checks it too; this holds for writes that bypass it.
  constraint deals_value_minor_cap check (value_minor is null or (value_minor >= 0 and value_minor <= 1000000000000)),
  check ((value_minor is null) = (currency is null)),
  check ((status = 'open') = (closed_at is null)),
  check ((status = 'lost') = (lost_reason_code is not null)),
  foreign key (contact_id, workspace_id) references contacts (id, workspace_id) on delete restrict,
  foreign key (company_id, workspace_id) references companies (id, workspace_id) on delete set null (company_id),
  foreign key (stage_id, pipeline_id, workspace_id) references pipeline_stages (id, pipeline_id, workspace_id) on delete restrict,
  foreign key (owner_member_id, workspace_id) references memberships (id, workspace_id) on delete restrict,
  foreign key (source_thread_id, workspace_id) references inbox_threads (id, workspace_id) on delete set null (source_thread_id)
);
call app_internal.enable_tenant_rls('deals');
create index deals_board_idx on deals (workspace_id, pipeline_id, status, stage_id, created_at desc);
create index deals_contact_idx on deals (contact_id);
create index deals_owner_idx on deals (workspace_id, owner_member_id, status);

create table deal_line_items (
  id text primary key check (id ~ '^dli_[0-9a-hjkmnp-tv-z]{26}$'),
  workspace_id text not null references workspaces (id) on delete cascade,
  deal_id text not null,
  position integer not null check (position >= 0),
  description text not null check (length(description) between 1 and 200),
  quantity numeric(9, 2) not null check (quantity > 0 and quantity <= 100000),
  unit_price_minor bigint not null check (unit_price_minor >= 0 and unit_price_minor <= 1000000000000),
  discount_percent numeric(5, 2) not null default 0 check (discount_percent between 0 and 100),
  total_minor bigint not null check (total_minor >= 0),
  unique (deal_id, position),
  foreign key (deal_id, workspace_id) references deals (id, workspace_id) on delete cascade
);
call app_internal.enable_tenant_rls('deal_line_items');

-- Append-only: history and notes are never rewritten.
create table deal_stage_changes (
  id text primary key check (id ~ '^dsc_[0-9a-hjkmnp-tv-z]{26}$'),
  workspace_id text not null references workspaces (id) on delete cascade,
  deal_id text not null,
  from_stage_name text,
  to_stage_name text not null,
  from_status text not null check (from_status in ('open', 'won', 'lost')),
  to_status text not null check (to_status in ('open', 'won', 'lost')),
  actor_member_id text,
  source text not null check (source in ('user', 'manager_override', 'reopen', 'pipeline_edit', 'agent', 'import', 'created')),
  reason text check (length(reason) <= 1000),
  at timestamptz not null default now(),
  foreign key (deal_id, workspace_id) references deals (id, workspace_id) on delete cascade
);
call app_internal.enable_tenant_rls('deal_stage_changes');
create index deal_stage_changes_deal_idx on deal_stage_changes (deal_id, at);
revoke update, delete, truncate on deal_stage_changes from app_rw;
grant delete on deal_stage_changes to app_rw;
-- Rows go with their deal (on delete cascade), which needs delete; updates stay forbidden.
revoke update on deal_stage_changes from app_rw;

create table deal_notes (
  id text primary key check (id ~ '^dnt_[0-9a-hjkmnp-tv-z]{26}$'),
  workspace_id text not null references workspaces (id) on delete cascade,
  deal_id text not null,
  -- Null when the agent wrote it (ADR-115 §7); the timeline shows who.
  author_member_id text,
  body text not null check (length(body) between 1 and 4000),
  created_at timestamptz not null default now(),
  foreign key (deal_id, workspace_id) references deals (id, workspace_id) on delete cascade,
  foreign key (author_member_id, workspace_id) references memberships (id, workspace_id) on delete cascade
);
call app_internal.enable_tenant_rls('deal_notes');
create index deal_notes_deal_idx on deal_notes (deal_id, created_at);

-- Tasks ------------------------------------------------------------------------------------------

create table tasks (
  id text primary key check (id ~ '^task_[0-9a-hjkmnp-tv-z]{26}$'),
  workspace_id text not null references workspaces (id) on delete cascade,
  revision integer not null default 0 check (revision >= 0),
  title text not null check (length(title) between 1 and 200),
  description text check (length(description) <= 2000),
  type text not null default 'follow_up' check (type in ('follow_up', 'call', 'whatsapp', 'email', 'meeting', 'proposal', 'other')),
  priority text not null default 'normal' check (priority in ('low', 'normal', 'high', 'urgent')),
  due_at timestamptz,
  remind_at timestamptz,
  -- When the reminder was delivered; null = armed. Reset whenever remind_at changes (once per arming).
  reminder_fired_at timestamptz,
  assignee_member_id text not null,
  deal_id text,
  contact_id text,
  thread_id text,
  message_id text,
  status text not null default 'open' check (status in ('open', 'done', 'cancelled')),
  outcome text check (length(outcome) <= 1000),
  created_by text,
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  completed_by text,
  updated_at timestamptz not null default now(),
  unique (id, workspace_id),
  check ((status = 'open') = (completed_at is null)),
  foreign key (assignee_member_id, workspace_id) references memberships (id, workspace_id) on delete restrict,
  foreign key (deal_id, workspace_id) references deals (id, workspace_id) on delete cascade,
  foreign key (contact_id, workspace_id) references contacts (id, workspace_id) on delete cascade,
  foreign key (thread_id, workspace_id) references inbox_threads (id, workspace_id) on delete set null (thread_id),
  foreign key (message_id, workspace_id) references inbox_messages (id, workspace_id) on delete set null (message_id)
);
call app_internal.enable_tenant_rls('tasks');
create index tasks_assignee_idx on tasks (workspace_id, assignee_member_id, status, due_at);
create index tasks_deal_idx on tasks (deal_id) where deal_id is not null;
create index tasks_contact_idx on tasks (contact_id) where contact_id is not null;
create index tasks_reminder_idx on tasks (remind_at) where status = 'open' and reminder_fired_at is null;

-- Pre-tenant lookup (ADR-015): tasks whose reminder is due, ids only.
grant select (id, workspace_id, status, remind_at, due_at, reminder_fired_at) on tasks to app_lookup;

create function lookup.task_reminders_due(p_limit integer)
returns table (task_id text, workspace_id text)
language sql stable security definer
set search_path = pg_catalog, public
as $$
  select t.id, t.workspace_id from public.tasks t
  where t.status = 'open' and t.reminder_fired_at is null
    and t.remind_at is not null and t.remind_at <= now()
  order by t.remind_at, t.id
  limit p_limit
$$;
revoke all on function lookup.task_reminders_due(integer) from public;
grant execute on function lookup.task_reminders_due(integer) to app_rw;
alter function lookup.task_reminders_due(integer) owner to app_lookup;
