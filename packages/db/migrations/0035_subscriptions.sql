-- 0035 Subscriptions without a payment provider, and the Back Office's cross-tenant counts
-- (ADR-098 §§4, 6). Runs as app_migrator.
--
-- Subscriptions: which plan version a workspace is on, for which period, and whether it is running,
-- set by an administrator. It records no payment. A platform table like `workspaces` and `plans`:
-- tenants never write it, administrators act across workspaces, and the list filters across all of
-- them. The owner is (owner_kind, owner_id), ADR-085's shape, so an agency subscription later is a
-- new owner_kind rather than a new table. It has no `workspace_id` column on purpose: in this
-- repository that name means "a tenant row under RLS", and this row is owned by the platform.
--
-- Lookups: the Back Office lists counted memberships and joined trials on the platform connection,
-- where forced RLS returns no rows, so member counts read 0 and trial columns read null. These
-- functions run as app_lookup (ADR-015) and return ids, counts, a plan key and dates only.
--
-- Safety: additive. One new table, new functions, and one permission added to the built-in
-- Billing role where it is missing.

create table subscriptions (
  id text primary key check (id ~ '^sub_[0-9a-hjkmnp-tv-z]{26}$'),
  owner_kind text not null default 'workspace' check (owner_kind in ('workspace')),
  owner_id text not null references workspaces (id) on delete cascade,
  plan_key text not null check (plan_key ~ '^[a-z][a-z0-9_]{0,31}$'),
  plan_version integer not null check (plan_version >= 1),
  interval text not null check (interval in ('monthly', 'annual')),
  -- Stored states only. Trialing, expiring soon, in grace and lapsed are derived from the clock.
  status text not null default 'active' check (status in ('active', 'suspended', 'cancelled')),
  current_period_start timestamptz not null,
  current_period_end timestamptz not null,
  suspended_at timestamptz,
  suspended_by text references users (id) on delete set null,
  suspended_reason text check (suspended_reason is null or length(suspended_reason) between 8 and 500),
  cancelled_at timestamptz,
  cancelled_by text references users (id) on delete set null,
  cancelled_reason text check (cancelled_reason is null or length(cancelled_reason) between 8 and 500),
  -- Bumped by every change; the API sends it as the ETag and requires it back in If-Match.
  revision integer not null default 1 check (revision >= 1),
  created_by text references users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (current_period_end > current_period_start),
  check (status <> 'suspended' or suspended_at is not null),
  check (status <> 'cancelled' or cancelled_at is not null)
);
-- One live subscription per owner, enforced by the database.
create unique index subscriptions_live_owner_idx on subscriptions (owner_kind, owner_id)
  where status <> 'cancelled';
create index subscriptions_owner_idx on subscriptions (owner_kind, owner_id, created_at desc);
create index subscriptions_period_idx on subscriptions (status, current_period_end);

-- ADR-098 §4: the built-in Billing role manages subscriptions.
update admin_roles
set permissions = permissions || '["subscriptions.write"]'::jsonb, updated_at = now()
where key = 'billing' and is_builtin and not (permissions ? 'subscriptions.write');

-- Lookups for the Back Office ------------------------------------------------------------------

grant select (workspace_id, plan_key, status, ends_at) on trials to app_lookup;

-- Members per workspace, for the given workspaces.
create function lookup.workspace_member_counts(p_workspace_ids text[])
returns table (workspace_id text, members integer)
language sql stable security definer
set search_path = pg_catalog, public
as $$
  select m.workspace_id, count(*)::integer
  from public.memberships m
  where m.workspace_id = any (p_workspace_ids)
  group by m.workspace_id
$$;

-- Workspaces per user, for the given users.
create function lookup.user_workspace_counts(p_user_ids text[])
returns table (user_id text, workspaces integer)
language sql stable security definer
set search_path = pg_catalog, public
as $$
  select m.user_id, count(*)::integer
  from public.memberships m
  where m.user_id = any (p_user_ids)
  group by m.user_id
$$;

-- Every trial whose cached status is active. Callers compare ends_at with the clock themselves,
-- because the status column is a cache the janitor maintains (ADR-078 §5).
create function lookup.active_trials()
returns table (workspace_id text, plan_key text, ends_at timestamptz)
language sql stable security definer
set search_path = pg_catalog, public
as $$
  select t.workspace_id, t.plan_key, t.ends_at from public.trials t where t.status = 'active'
$$;

revoke all on function lookup.workspace_member_counts(text[]) from public;
revoke all on function lookup.user_workspace_counts(text[]) from public;
revoke all on function lookup.active_trials() from public;
grant execute on function lookup.workspace_member_counts(text[]) to app_rw;
grant execute on function lookup.user_workspace_counts(text[]) to app_rw;
grant execute on function lookup.active_trials() to app_rw;

-- Last: after this app_migrator no longer owns them. The grants above carry over.
alter function lookup.workspace_member_counts(text[]) owner to app_lookup;
alter function lookup.user_workspace_counts(text[]) owner to app_lookup;
alter function lookup.active_trials() owner to app_lookup;
