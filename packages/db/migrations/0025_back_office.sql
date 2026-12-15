-- 0025 the Back Office: platform administration, trials, plans and entitlements (ADR-078).
-- Runs as app_migrator.
--
-- Two kinds of table are created here and the difference is the whole security argument:
--
--   Platform tables (no workspace_id, no RLS), like users and sessions: admin_roles,
--   platform_admins, admin_audit_log, trial_grants, platform_settings, plans, plan_prices.
--   The subject is a person, the platform, or the catalogue — there is no workspace to scope to,
--   and inventing one would be a lie that RLS would then enforce. They are reachable only from the
--   admin authorization path and the catalogue reader, never from a tenant query path, and app_rw
--   still has no BYPASSRLS.
--
--   Tenant tables (workspace_id, forced RLS, the standard policy): trials, entitlement_grants.
--   Both belong to exactly one workspace, so both get the same isolation as every other tenant
--   table, and both have a two-tenant test.
--
-- Platform administration is deliberately NOT a memberships.role value. A workspace role says what
-- a member may do inside a workspace they belong to; an admin acts across workspaces and belongs to
-- none. Putting it in memberships would make administrative power grantable per workspace, visible
-- to withWorkspace, and reachable by a customer who can edit their own membership (ADR-078 §1).
--
-- Safety: every statement is additive. Nothing is dropped, renamed or rewritten, and no existing
-- column changes type or nullability, so rolling back is dropping what this file creates.
--
-- No grant statement: 0001 sets default privileges for tables app_migrator creates in public, so
-- app_rw already has them. An explicit grant here would only drift from that.

-- Platform administration ----------------------------------------------------------------------

-- A named set of permission keys. Administrators are assigned a role; the role carries the grant.
-- Built-in roles are seeded below and refused by the API's write paths, so the superadmin role
-- cannot be edited into something weaker or broader from the outside (ADR-078 §2).
create table admin_roles (
  id text primary key check (id ~ '^arol_[0-9a-hjkmnp-tv-z]{26}$'),
  key text not null unique check (key ~ '^[a-z][a-z0-9_]{1,31}$'),
  name text not null check (length(name) between 1 and 100),
  description text not null default '' check (length(description) <= 500),
  -- An array of permission keys, parsed with its zod schema on read and on write. Default-deny:
  -- a permission absent from this array is refused, and there is no wildcard but the built-in
  -- superadmin, which the authorization code special-cases rather than storing as '*'.
  permissions jsonb not null default '[]' check (jsonb_typeof(permissions) = 'array'),
  is_builtin boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Who is an administrator. A revoked grant is kept, never deleted: "who had access in October" is
-- an audit question, and a deleted row cannot answer it.
create table platform_admins (
  id text primary key check (id ~ '^padm_[0-9a-hjkmnp-tv-z]{26}$'),
  user_id text not null references users (id) on delete cascade,
  role_id text not null references admin_roles (id),
  granted_by text references users (id) on delete set null,
  granted_at timestamptz not null default now(),
  revoked_at timestamptz,
  revoked_by text references users (id) on delete set null,
  note text not null default '' check (length(note) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- revoked_by may later become null (user deleted), so only one direction is enforced.
  check (revoked_by is null or revoked_at is not null)
);
-- At most one live grant per person. A second grant has to revoke the first, which keeps the
-- authorization read unambiguous: there is never a choice of which role applies.
create unique index platform_admins_live_user_idx on platform_admins (user_id)
  where revoked_at is null;
create index platform_admins_role_idx on platform_admins (role_id);

-- Every administrative mutation, append-only. Platform-scoped because an admin action often has no
-- workspace at all. No route updates or deletes a row here.
create table admin_audit_log (
  id text primary key check (id ~ '^aal_[0-9a-hjkmnp-tv-z]{26}$'),
  actor_user_id text not null references users (id) on delete cascade,
  -- The permission the actor used, so an entry says by what authority, not merely by whom.
  permission text not null check (length(permission) between 1 and 100),
  action text not null check (length(action) between 1 and 100),
  target_type text not null check (length(target_type) between 1 and 50),
  target_id text,
  -- Which workspace the action was *about*, when it was about one; null for platform-wide actions.
  --
  -- Deliberately not called workspace_id. In this repository that name means "the tenant that owns
  -- this row", and the migration guard enforces it by requiring RLS on any table that has one —
  -- correctly, and it caught this column when it was misnamed. An audit entry is owned by the
  -- platform, not by the workspace it mentions: it must stay readable to an administrator who is a
  -- member of no workspace, and a platform-wide action has no workspace at all.
  target_workspace_id text references workspaces (id) on delete set null,
  -- The state before and after. Carries no secret, token or password material: the writers pass
  -- redacted views, and a test asserts the shapes they pass.
  before jsonb check (before is null or jsonb_typeof(before) = 'object'),
  after jsonb check (after is null or jsonb_typeof(after) = 'object'),
  request_id text check (request_id is null or length(request_id) <= 64),
  -- A hash, not an address: enough to correlate, not a stored identifier for a person.
  ip_hash text check (ip_hash is null or ip_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now()
);
create index admin_audit_log_actor_idx on admin_audit_log (actor_user_id, created_at desc);
create index admin_audit_log_target_idx on admin_audit_log (target_type, target_id);
create index admin_audit_log_workspace_idx on admin_audit_log (target_workspace_id, created_at desc)
  where target_workspace_id is not null;

-- Platform settings ----------------------------------------------------------------------------

-- Values an administrator may change without a deploy: the default trial duration, the extension
-- caps. Read through a zod schema per key. Not a general key-value store for application state.
create table platform_settings (
  key text primary key check (key ~ '^[a-z][a-z0-9_.]{1,63}$'),
  value jsonb not null,
  updated_by text references users (id) on delete set null,
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

-- The plan catalogue ---------------------------------------------------------------------------

-- Versioned, and a published version is immutable: editing a published plan creates the next
-- version as a draft. That is what makes "what did this customer buy in January" answerable.
-- Immutability is enforced in the repository, which refuses an update whose row is published, and
-- is covered by a test; it is not a trigger, because this repository sets updated_at from the
-- application and keeps write rules in one readable place.
create table plans (
  id text primary key check (id ~ '^pln_[0-9a-hjkmnp-tv-z]{26}$'),
  key text not null check (key ~ '^[a-z][a-z0-9_]{0,31}$'),
  version integer not null check (version >= 1),
  status text not null default 'draft' check (status in ('draft', 'published', 'retired')),
  name text not null check (length(name) between 1 and 100),
  description text not null default '' check (length(description) <= 1000),
  -- Capability flags and numeric limits, each parsed with its zod schema on read and on write.
  -- These configure what a plan grants; they are not the published commercial promises, which stay
  -- as they are until the owner decides C1 and C3 (docs/marketing/commercial-decisions.md).
  capabilities jsonb not null default '{}' check (jsonb_typeof(capabilities) = 'object'),
  limits jsonb not null default '{}' check (jsonb_typeof(limits) = 'object'),
  -- Whether this plan appears on the public pricing page.
  is_public boolean not null default false,
  sort_order integer not null default 0,
  published_at timestamptz,
  published_by text references users (id) on delete set null,
  retired_at timestamptz,
  retired_by text references users (id) on delete set null,
  created_by text references users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (key, version),
  check (status <> 'published' or published_at is not null),
  check (status <> 'retired' or retired_at is not null)
);
-- One published version per plan key at a time. The pricing page reads this index's rows, so a
-- second published version cannot create an ambiguous public price.
create unique index plans_published_key_idx on plans (key) where status = 'published';
create index plans_status_idx on plans (status, sort_order);

create table plan_prices (
  id text primary key check (id ~ '^ppr_[0-9a-hjkmnp-tv-z]{26}$'),
  plan_id text not null references plans (id) on delete cascade,
  interval text not null check (interval in ('monthly', 'annual')),
  -- Integer minor units. Null only when the price is a custom quote, which Enterprise is.
  amount_cents integer check (amount_cents is null or amount_cents >= 0),
  currency text not null default 'USD' check (currency ~ '^[A-Z]{3}$'),
  is_contact_sales boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (plan_id, interval),
  -- Either a number or a custom quote, never both and never neither.
  check ((is_contact_sales and amount_cents is null) or (not is_contact_sales and amount_cents is not null))
);

-- Trials ---------------------------------------------------------------------------------------

-- A trial belongs to one workspace, so this is a tenant table with the standard isolation.
--
-- ends_at is computed on the server from now() plus the configured duration. No client sends a
-- time and nothing reads a client clock. Expiry is derived by comparing now() with ends_at;
-- `status` is a cache the janitor maintains for reporting, and entitlement never waits for it, so
-- a stalled worker cannot extend anybody's access (ADR-078 §5).
create table trials (
  id text primary key check (id ~ '^trl_[0-9a-hjkmnp-tv-z]{26}$'),
  workspace_id text not null references workspaces (id) on delete cascade,
  plan_key text not null check (plan_key ~ '^[a-z][a-z0-9_]{0,31}$'),
  status text not null default 'active' check (status in ('active', 'expired', 'terminated', 'converted')),
  started_at timestamptz not null default now(),
  ends_at timestamptz not null,
  -- What the trial was first given, kept so an extension is visible as an extension.
  original_ends_at timestamptz not null,
  extended_seconds integer not null default 0 check (extended_seconds >= 0),
  extension_count integer not null default 0 check (extension_count >= 0),
  terminated_at timestamptz,
  terminated_by text references users (id) on delete set null,
  terminated_reason text check (terminated_reason is null or length(terminated_reason) between 1 and 500),
  created_by text references users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at > started_at),
  check (status <> 'terminated' or terminated_at is not null)
);
call app_internal.enable_tenant_rls('trials');
-- One active trial per workspace, enforced by the database rather than by a read-then-write, so
-- two concurrent activations produce one trial and one refusal instead of two trials.
create unique index trials_active_workspace_idx on trials (workspace_id) where status = 'active';
create index trials_ends_at_idx on trials (ends_at) where status = 'active';

-- Who has already had a trial. A platform ledger, because it has to outlive the workspace: the
-- point is that deleting the workspace and starting again does not clear it.
--
-- The subject is stored as a hash, never as an address, and there is one row per subject kind
-- (a normalised email, or a user id) so a person is caught by either.
create table trial_grants (
  subject_hash text primary key check (subject_hash ~ '^[0-9a-f]{64}$'),
  subject_kind text not null check (subject_kind in ('email', 'user')),
  first_granted_at timestamptz not null default now(),
  last_granted_at timestamptz not null default now(),
  grant_count integer not null default 1 check (grant_count >= 1),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Entitlement grants ---------------------------------------------------------------------------

-- Paid capability given without a payment: a pilot, goodwill, or an enterprise deal invoiced
-- offline. These are NOT payments. They create no transaction, no invoice and no Paddle object,
-- and the Back Office reports them as grants (ADR-078 §7).
--
-- reason is not null and has a length floor, because an unexplained grant of paid capability is
-- not acceptable in an audit.
create table entitlement_grants (
  id text primary key check (id ~ '^egr_[0-9a-hjkmnp-tv-z]{26}$'),
  workspace_id text not null references workspaces (id) on delete cascade,
  plan_key text not null check (plan_key ~ '^[a-z][a-z0-9_]{0,31}$'),
  plan_version integer not null check (plan_version >= 1),
  reason text not null check (length(reason) between 8 and 1000),
  granted_by text references users (id) on delete set null,
  granted_at timestamptz not null default now(),
  -- Null means open-ended, which is why the Back Office asks for confirmation on one.
  expires_at timestamptz,
  revoked_at timestamptz,
  revoked_by text references users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (revoked_by is null or revoked_at is not null),
  check (expires_at is null or expires_at > granted_at)
);
call app_internal.enable_tenant_rls('entitlement_grants');
create index entitlement_grants_live_idx on entitlement_grants (workspace_id, plan_key)
  where revoked_at is null;

-- Support tooling has no business reading who the administrators are, or the audit trail of their
-- actions: that is the same argument as sessions and accounts in 0003 (threat T12).
revoke all on platform_admins, admin_roles, admin_audit_log, trial_grants from app_admin_ro;

-- Built-in roles -------------------------------------------------------------------------------
--
-- Seeded here so a fresh database has them and the bootstrap grant has something to point at.
-- `superadmin` holds no permission list: the authorization code treats the built-in superadmin key
-- as allowing every permission, rather than storing a '*' that a later edit could widen by
-- accident. The API refuses writes to any is_builtin row.
insert into admin_roles (id, key, name, description, permissions, is_builtin) values
  (
    'arol_00000000000000000000000001',
    'superadmin',
    'Super administrator',
    'Every permission, including granting and revoking administrator access.',
    '[]',
    true
  ),
  (
    'arol_00000000000000000000000002',
    'support',
    'Support',
    'Read customers, workspaces and trials, and extend a trial. No plan, pricing or admin changes.',
    '["overview.read","users.read","workspaces.read","trials.read","trials.extend","audit.read"]',
    true
  ),
  (
    'arol_00000000000000000000000003',
    'billing',
    'Billing',
    'Read customers and manage the plan catalogue, prices and entitlement grants.',
    '["overview.read","users.read","workspaces.read","trials.read","plans.read","plans.write","plans.publish","subscriptions.read","subscriptions.grant","audit.read"]',
    true
  ),
  (
    'arol_00000000000000000000000004',
    'readonly',
    'Read only',
    'Read everything the Back Office shows, and change nothing.',
    '["overview.read","users.read","workspaces.read","trials.read","plans.read","subscriptions.read","integrations.read","audit.read","settings.read"]',
    true
  )
on conflict (key) do nothing;
