-- 0053 Tickets (ADR-139). Runs as app_migrator.
--
-- A ticket is the record of one customer problem a person has to look into. The agent's handoff opens
-- it, taking it takes the conversation, and solving it ends the conversation's cycle. A ticket outlives
-- its conversation: deleting a thread or a contact leaves the ticket without the link.
--
-- Safety: additive.

create table tickets (
  id text primary key check (id ~ '^tkt_[0-9a-hjkmnp-tv-z]{26}$'),
  workspace_id text not null references workspaces (id) on delete cascade,
  revision integer not null default 0 check (revision >= 0),
  -- What people say to each other: "ticket 42". Counted per workspace, under an advisory lock.
  number integer not null check (number >= 1),
  subject text not null check (length(subject) between 1 and 200),
  summary text check (length(summary) <= 2000),
  status text not null default 'open' check (status in ('open', 'waiting', 'solved')),
  priority text not null default 'normal' check (priority in ('low', 'normal', 'high', 'urgent')),
  origin text not null check (origin in ('agent', 'member')),
  assignee_member_id text,
  thread_id text,
  contact_id text,
  bot_id text,
  solution text check (length(solution) <= 1000),
  created_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  solved_at timestamptz,
  solved_by text,
  unique (id, workspace_id),
  unique (workspace_id, number),
  check ((status = 'solved') = (solved_at is not null)),
  foreign key (assignee_member_id, workspace_id) references memberships (id, workspace_id) on delete set null (assignee_member_id),
  foreign key (created_by, workspace_id) references memberships (id, workspace_id) on delete set null (created_by),
  foreign key (solved_by, workspace_id) references memberships (id, workspace_id) on delete set null (solved_by),
  foreign key (thread_id, workspace_id) references inbox_threads (id, workspace_id) on delete set null (thread_id),
  foreign key (contact_id, workspace_id) references contacts (id, workspace_id) on delete set null (contact_id),
  foreign key (bot_id, workspace_id) references bots (id, workspace_id) on delete set null (bot_id)
);
call app_internal.enable_tenant_rls('tickets');
-- One problem at a time per conversation, so a second handoff adds to the ticket that is open.
create unique index tickets_one_unsolved_key on tickets (thread_id) where status <> 'solved';
create index tickets_list_idx on tickets (workspace_id, status, number desc);
create index tickets_assignee_idx on tickets (workspace_id, assignee_member_id, status);
create index tickets_contact_idx on tickets (contact_id) where contact_id is not null;

-- What happened to a ticket, and who did it. Append-only: rows go only with their ticket.
create table ticket_events (
  id text primary key check (id ~ '^tkv_[0-9a-hjkmnp-tv-z]{26}$'),
  workspace_id text not null references workspaces (id) on delete cascade,
  ticket_id text not null,
  seq bigint generated always as identity,
  kind text not null check (kind in ('opened', 'handed_over', 'assigned', 'waiting', 'open', 'priority', 'solved', 'reopened')),
  -- Null when the agent, the customer or a member who has left did it.
  actor_member_id text,
  to_member_id text,
  -- The reason of a handover, the new priority, or how it was solved.
  detail text check (length(detail) <= 2000),
  at timestamptz not null default now(),
  foreign key (ticket_id, workspace_id) references tickets (id, workspace_id) on delete cascade,
  foreign key (actor_member_id, workspace_id) references memberships (id, workspace_id) on delete set null (actor_member_id),
  foreign key (to_member_id, workspace_id) references memberships (id, workspace_id) on delete set null (to_member_id)
);
call app_internal.enable_tenant_rls('ticket_events');
create index ticket_events_ticket_idx on ticket_events (ticket_id, seq);
revoke update, truncate on ticket_events from app_rw;
