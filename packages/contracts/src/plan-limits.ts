import { z } from "zod";
import { ModelTier } from "./models";
import { SEEDED_CATALOG } from "./plan-catalog";
import { SUBSCRIPTION_PHASES } from "./subscription-phase";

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
  /**
   * ADR-098 §4: the workspace's subscription, when it has one, so the Studio can say what the
   * Back Office decided: suspended, lapsed, or in its grace weeks. Null for a workspace without one.
   */
  standing: z
    .object({
      phase: z.enum(SUBSCRIPTION_PHASES),
      periodEnd: z.coerce.date(),
      graceEndsAt: z.coerce.date(),
    })
    .nullable()
    .default(null),
});
export type QuotaStatus = z.infer<typeof QuotaStatus>;

/**
 * The seeded catalogue lives in `plan-catalog.ts`, which imports nothing, so the public site can
 * bundle it without zod (ADR-098 §3). The type check against the schemas stays here.
 */
export const PLAN_CATALOG_V1 = SEEDED_CATALOG satisfies readonly {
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
