-- 0028 Agencies (ADR-085 §2.4). Runs as app_migrator.
--
-- An agency is an organisation above workspaces. These are platform tables (no workspace_id of
-- their own, no RLS), like workspaces and admin_roles, and they are read only by the agency
-- authorization path. They never grant access to tenant data by themselves: an agency member reaches
-- a client workspace only through a real `memberships` row provisioned in that workspace, so every
-- tenant query keeps going through withWorkspace and RLS, unchanged.

create table agencies (
  id text primary key check (id ~ '^agy_[0-9a-hjkmnp-tv-z]{26}$'),
  name text not null check (length(name) between 1 and 80),
  -- The workspace on the Agency plan that the agency belongs to; its plan decides the agency's limits.
  home_workspace_id text not null unique references workspaces (id) on delete restrict,
  owner_user_id text not null references users (id) on delete restrict,
  status text not null default 'active' check (status in ('active', 'suspended')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table agency_members (
  id text primary key check (id ~ '^agm_[0-9a-hjkmnp-tv-z]{26}$'),
  agency_id text not null references agencies (id) on delete cascade,
  user_id text not null references users (id) on delete cascade,
  role text not null check (role in ('owner', 'admin', 'developer', 'billing', 'support')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (agency_id, user_id)
);
-- Exactly one owner per agency.
create unique index agency_members_owner_idx on agency_members (agency_id) where role = 'owner';

-- A client workspace belongs to at most one agency (the primary key). The column is named
-- client_workspace_id, not workspace_id: this is an agency-scoped platform row that points at a
-- workspace, not a tenant row (the migration guard treats every workspace_id column as tenant data).
create table agency_workspaces (
  client_workspace_id text primary key references workspaces (id) on delete cascade,
  agency_id text not null references agencies (id) on delete cascade,
  client_name text not null check (length(client_name) between 1 and 80),
  status text not null default 'active' check (status in ('active', 'suspended')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index agency_workspaces_agency_idx on agency_workspaces (agency_id, created_at);

-- Which client workspaces an agency member may open, and the workspace role provisioned for them.
create table agency_member_access (
  agency_member_id text not null references agency_members (id) on delete cascade,
  client_workspace_id text not null references agency_workspaces (client_workspace_id) on delete cascade,
  role text not null check (role in ('admin', 'builder', 'viewer')),
  created_at timestamptz not null default now(),
  primary key (agency_member_id, client_workspace_id)
);
