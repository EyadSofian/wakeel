-- 0030 Model tiers on the published plans (ADR-088 §3.3). Runs as app_migrator.
--
-- Customers no longer bring model keys: the platform pays the provider, and each plan names the most
-- expensive model tier it includes. The values equal PLAN_CATALOG_V1 in
-- packages/contracts/src/plan-limits.ts; a test keeps the two equal. Only version 1 of the three
-- catalogue plans changes, and only where an administrator has not already set a tier.
--
-- Numbering: 0029 is the knowledge layer's migration (p23-3), which must be applied first.

update plans
set capabilities = capabilities || jsonb_build_object('modelTier', v.tier)
from (values ('starter', 'standard'), ('business', 'advanced'), ('agency', 'premium')) as v(key, tier)
where plans.key = v.key
  and plans.version = 1
  and not (plans.capabilities ? 'modelTier');
