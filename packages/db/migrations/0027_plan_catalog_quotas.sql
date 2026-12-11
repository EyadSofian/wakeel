-- 0027 The three published plans and the monthly turn ledger (ADR-085 §2.1, §2.3). Runs as app_migrator.
--
-- Plans: Starter, Business and Agency, version 1, exactly the values in
-- packages/contracts/src/plan-limits.ts (PLAN_CATALOG_V1); a test keeps the two equal. They are
-- inserted published, so entitlement can resolve their limits. `on conflict do nothing` makes the
-- seed safe where an administrator already created a plan with one of these keys: that one wins.
--
-- Turns: one row per accepted live message, keyed by the inbound event, so a retried or re-drained
-- turn never counts twice. A tenant table with the standard isolation.

insert into plans (id, key, version, status, name, description, capabilities, limits, is_public, sort_order, published_at)
values
  ('pln_01m9jhrgda85jdpatsg9p9xf43', 'starter', 1, 'published', 'Starter',
   'For a developer or a small business putting its first agents in front of customers.',
   '{"agency": false, "templates": false, "evaluations": false, "whiteLabel": false}',
   '{"agents": 5, "workspaces": 1, "members": 5, "turnsPerMonth": 10000, "storageBytes": 2147483648}',
   true, 10, now()),
  ('pln_01m9jhrgdb2vrrsf0s46zn5w3p', 'business', 1, 'published', 'Business',
   'For a company running agents across sales, support and operations, with several teams.',
   '{"agency": false, "templates": true, "evaluations": true, "whiteLabel": false}',
   '{"agents": 25, "workspaces": 5, "members": 15, "turnsPerMonth": 25000, "storageBytes": 10737418240}',
   true, 20, now()),
  ('pln_01m9jhrgdber30w3q54p59wjhx', 'agency', 1, 'published', 'Agency',
   'For agencies and software houses that build and run AI agents for their own clients.',
   '{"agency": true, "templates": true, "evaluations": true, "whiteLabel": true}',
   '{"agents": null, "workspaces": 10, "members": 25, "turnsPerMonth": 50000, "storageBytes": 26843545600, "clientWorkspaces": 10, "membersPerClientWorkspace": 5, "customDomains": 1, "concurrentRuns": 25}',
   true, 30, now())
on conflict do nothing;

insert into plan_prices (id, plan_id, interval, amount_cents, currency, is_contact_sales)
select v.id, p.id, v.interval, v.amount, 'USD', false
from (values
  ('ppr_01m9jhrgdbebatwnny1v578kpp', 'starter', 'monthly', 20000),
  ('ppr_01m9jhrgdbm80whdp1xf2c69z1', 'starter', 'annual', 228000),
  ('ppr_01m9jhrgdbmxvd15kgm7xbp2z6', 'business', 'monthly', 40000),
  ('ppr_01m9jhrgdbkpcd1jz81qyqnww7', 'business', 'annual', 456000),
  ('ppr_01m9jhrgdb8zk4j20h7tsyrspg', 'agency', 'monthly', 60000),
  ('ppr_01m9jhrgdbd2yhxjg9qj81nts7', 'agency', 'annual', 684000)
) as v(id, key, interval, amount)
join plans p on p.key = v.key and p.version = 1
on conflict do nothing;

create table quota_turns (
  workspace_id text not null references workspaces (id) on delete cascade,
  -- `YYYY-MM` in UTC: the allowance's month.
  period text not null check (period ~ '^\d{4}-\d{2}$'),
  -- The inbound event the turn answers; the same event never counts twice.
  event_id text not null,
  created_at timestamptz not null default now(),
  primary key (workspace_id, event_id)
);
call app_internal.enable_tenant_rls('quota_turns');
create index quota_turns_period_idx on quota_turns (workspace_id, period);
