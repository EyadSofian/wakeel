import { z } from "zod";
import { ModelTier } from "./models";

/**
 * What a plan allows (ADR-085 §2.1). Stored as `plans.limits` and `plans.capabilities` (migration
 * 0025) and parsed with these schemas on read and on write. `agents: null` means no cap on how many
 * agents may be created; it never means unlimited usage: turns, storage and concurrency always
 * carry a number.
 */
const count = z.number().int().nonnegative();

export const PlanLimits = z.object({
  agents: count.nullable(),
  workspaces: count,
  members: count,
  turnsPerMonth: count,
  storageBytes: count,
  clientWorkspaces: count.optional(),
  membersPerClientWorkspace: count.optional(),
  customDomains: count.optional(),
  concurrentRuns: count.optional(),
});
export type PlanLimits = z.infer<typeof PlanLimits>;

export const PlanCapabilities = z.object({
  agency: z.boolean().default(false),
  templates: z.boolean().default(false),
  evaluations: z.boolean().default(false),
  whiteLabel: z.boolean().default(false),
  /** The most expensive model tier the plan includes (ADR-088 §3.3). Missing means the lowest. */
  modelTier: ModelTier.default("standard"),
});
export type PlanCapabilities = z.infer<typeof PlanCapabilities>;

/** A resource the quota module counts before something is created or run. */
export const QuotaResource = z.enum(["agents", "members", "storageBytes", "turnsPerMonth"]);
export type QuotaResource = z.infer<typeof QuotaResource>;

/** Where a workspace stands against its plan: the Studio's usage meters read this. */
export const QuotaStatus = z.object({
  planKey: z.string(),
  /** False for a workspace on no catalogued plan (pilots, legacy): nothing is enforced. */
  enforced: z.boolean(),
  period: z.string().regex(/^\d{4}-\d{2}$/),
  limits: PlanLimits.nullable(),
  used: z.object({ agents: count, members: count, storageBytes: count, turnsPerMonth: count }),
});
export type QuotaStatus = z.infer<typeof QuotaStatus>;

const GB = 1024 * 1024 * 1024;

/**
 * The three published plans, version 1 (owner, 2026-12-11). Migration 0027 seeds exactly these
 * values; a test keeps the two equal. Prices are integer cents; annual is 5% off twelve months.
 */
export const PLAN_CATALOG_V1 = [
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
] as const satisfies readonly {
  key: string;
  name: string;
  monthlyCents: number;
  annualCents: number;
  limits: PlanLimits;
  capabilities: PlanCapabilities;
}[];

/** The month a usage counter belongs to, in UTC: `YYYY-MM`. */
export function quotaPeriod(now: Date): string {
  return now.toISOString().slice(0, 7);
}

/** Whether `used + adding` stays within `limit`; `null` is no cap. */
export function withinLimit(used: number, adding: number, limit: number | null): boolean {
  return limit === null || used + adding <= limit;
}
