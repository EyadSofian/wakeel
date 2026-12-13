-- 0034 The plan lifecycle in the Back Office (ADR-098 §1). Runs as app_migrator.
--
-- - plans gains Arabic copy, a revision for If-Match, and the reason a version was retired.
-- - At most one draft per plan key, enforced by the database, so two administrators who both click
--   "new version" get one draft and one refusal.
-- - trials remembers which version of the plan it started on, so a trial keeps the limits it was
--   given when a new version is published (ADR-098 §1, "workspaces on an old version keep it").
--
-- Safety: additive only. New columns are nullable or have a default, nothing is dropped or renamed,
-- and the Arabic names for the three seeded plans are set only where none is set yet.

alter table plans
  add column name_ar text check (name_ar is null or length(name_ar) between 1 and 100),
  add column description_ar text check (description_ar is null or length(description_ar) <= 1000),
  -- Bumped by every draft edit; the API sends it as the ETag and requires it back in If-Match.
  add column revision integer not null default 1 check (revision >= 1),
  -- Why a version left sale. Null when it was superseded by publishing the next version.
  add column retired_reason text check (retired_reason is null or length(retired_reason) between 1 and 500);

create unique index plans_draft_key_idx on plans (key) where status = 'draft';

alter table trials
  add column plan_version integer check (plan_version is null or plan_version >= 1);

-- The published names the public site already uses (apps/marketing/src/content/plans.ts).
update plans
set name_ar = v.name_ar, description_ar = v.description_ar
from (values
  ('starter', 'البداية', 'للفريق الذي يضع أول وكلائه في الإنتاج أمام العملاء.'),
  ('business', 'الأعمال', 'للشركة التي تشغّل وكلاء في المبيعات والدعم والعمليات عبر أكثر من فريق.'),
  ('agency', 'الوكالات', 'للوكالات وشركات البرمجيات التي تبني وتدير وكلاء ذكيين لعملائها.')
) as v(key, name_ar, description_ar)
where plans.key = v.key
  and plans.version = 1
  and plans.name_ar is null;

-- Trials already running keep plan_version null: entitlement reads null as "the published version,
-- else the newest", which for every key today is version 1. (A data update here would match no row:
-- trials has forced RLS and the migrator does not bypass it.)
