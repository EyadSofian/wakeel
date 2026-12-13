/**
 * The three published plans, version 1 (owner, 2026-12-11), as plain data with no imports.
 *
 * ADR-098: this is the seed's reference and the public site's fallback, and nothing else. The
 * price list is the Back Office catalogue (`GET /v1/plans`); migration 0027 seeded exactly these
 * values, and `plan-limits.test.ts` keeps the two equal. Kept free of zod so the public site can
 * bundle it; `plan-limits.ts` checks it against the schemas and re-exports it as PLAN_CATALOG_V1.
 */
const GB = 1024 * 1024 * 1024;

/** Prices are integer cents; annual is 5% off twelve months. */
export const SEEDED_CATALOG = [
  {
    key: "starter",
    name: "Starter",
    monthlyCents: 20_000,
    annualCents: 228_000,
    limits: { agents: 5, workspaces: 1, members: 5, turnsPerMonth: 10_000, storageBytes: 2 * GB },
    capabilities: { agency: false, templates: false, evaluations: false, whiteLabel: false, modelTier: "standard" },
  },
  {
    key: "business",
    name: "Business",
    monthlyCents: 40_000,
    annualCents: 456_000,
    limits: { agents: 25, workspaces: 5, members: 15, turnsPerMonth: 25_000, storageBytes: 10 * GB },
    capabilities: { agency: false, templates: true, evaluations: true, whiteLabel: false, modelTier: "advanced" },
  },
  {
    key: "agency",
    name: "Agency",
    monthlyCents: 60_000,
    annualCents: 684_000,
    limits: {
      agents: null,
      workspaces: 10,
      members: 25,
      turnsPerMonth: 50_000,
      storageBytes: 25 * GB,
      clientWorkspaces: 10,
      membersPerClientWorkspace: 5,
      customDomains: 1,
      concurrentRuns: 25,
    },
    capabilities: { agency: true, templates: true, evaluations: true, whiteLabel: true, modelTier: "premium" },
  },
] as const;
