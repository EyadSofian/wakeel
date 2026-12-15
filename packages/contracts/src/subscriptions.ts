import { z } from "zod";
import { SubscriptionId, WorkspaceId } from "./common";
import { PlanInterval, PlanKey } from "./plans";
import type { SubscriptionPhase } from "./subscription-phase";

export { SUBSCRIPTION_PHASES, type SubscriptionPhase } from "./subscription-phase";

/**
 * Subscriptions without a payment provider (ADR-098 §4).
 *
 * A subscription is which plan version a workspace is on, for which period, and whether it is
 * running. An administrator sets it; nothing here records or implies a payment.
 *
 * Only three states are stored. Everything else a screen shows — expiring soon, in grace, lapsed,
 * trialing — is derived from the clock by the pure functions below, so a janitor that never runs
 * cannot keep a workspace entitled, and the API, the worker and the Back Office agree.
 */

export const SubscriptionStatus = z.enum(["active", "suspended", "cancelled"]);
export type SubscriptionStatus = z.infer<typeof SubscriptionStatus>;

/** After the period ends, everything keeps working this long (ADR-085 §4.1, taken default). */
export const SUBSCRIPTION_GRACE_DAYS = 14;
/** "Expiring soon" in the Back Office: the period ends within this many days. */
export const SUBSCRIPTION_EXPIRING_DAYS = 14;
/** The longest one extension may add. */
export const SUBSCRIPTION_MAX_EXTEND_DAYS = 366;
/** The furthest ahead a period may end when a subscription is created: three years. */
export const SUBSCRIPTION_MAX_PERIOD_DAYS = 3 * 366;

const DAY_MS = 86_400_000;

/** What deciding entitlement and admission needs from a stored subscription. */
export interface SubscriptionFacts {
  planKey: string;
  planVersion: number;
  status: SubscriptionStatus;
  currentPeriodEnd: Date;
}

/** When grace ends for a period ending at `periodEnd`: after it, the workspace's agents stop. */
export function graceEndsAt(periodEnd: Date): Date {
  return new Date(periodEnd.getTime() + SUBSCRIPTION_GRACE_DAYS * DAY_MS);
}

/**
 * Where a subscription stands right now.
 *
 * `grace` is the 14 days after the period ends, when everything still works; `lapsed` is after
 * that, when live traffic stops exactly as for a suspension. The boundaries are exclusive: at the
 * exact end of the period the subscription is in grace.
 */
export function subscriptionPhase(sub: SubscriptionFacts, now: Date): SubscriptionPhase {
  if (sub.status === "cancelled") return "cancelled";
  if (sub.status === "suspended") return "suspended";
  const end = sub.currentPeriodEnd.getTime();
  const t = now.getTime();
  if (t < end) return end - t <= SUBSCRIPTION_EXPIRING_DAYS * DAY_MS ? "expiring" : "active";
  return t < graceEndsAt(sub.currentPeriodEnd).getTime() ? "grace" : "lapsed";
}

/** Whether this subscription decides the workspace's plan right now. A suspended one still does. */
export function subscriptionEntitles(sub: SubscriptionFacts | undefined, now: Date): boolean {
  if (sub === undefined) return false;
  const phase = subscriptionPhase(sub, now);
  return phase !== "cancelled" && phase !== "lapsed";
}

/**
 * Why the workspace may run no turns, or undefined when it may (ADR-098 §4). The code is the one
 * the Bridge answers and the trace records.
 */
export function subscriptionBlock(
  sub: SubscriptionFacts | undefined,
  now: Date,
): "workspace_suspended" | "subscription_lapsed" | undefined {
  if (sub === undefined) return undefined;
  const phase = subscriptionPhase(sub, now);
  if (phase === "suspended") return "workspace_suspended";
  if (phase === "lapsed") return "subscription_lapsed";
  return undefined;
}

// API ---------------------------------------------------------------------------------------------

const Reason = z.string().trim().min(8, "Give a reason of at least 8 characters").max(500);

export const Subscription = z.object({
  id: SubscriptionId,
  workspaceId: WorkspaceId,
  planKey: PlanKey,
  planVersion: z.number().int().min(1),
  interval: PlanInterval,
  status: SubscriptionStatus,
  currentPeriodStart: z.coerce.date(),
  currentPeriodEnd: z.coerce.date(),
  suspendedAt: z.coerce.date().nullable(),
  suspendedReason: z.string().nullable(),
  cancelledAt: z.coerce.date().nullable(),
  cancelledReason: z.string().nullable(),
  revision: z.number().int().min(1),
  createdAt: z.coerce.date(),
  updatedAt: z.coerce.date(),
  /** ADR-106: null when an administrator set it; "polar" when paid through Polar. */
  provider: z.enum(["polar"]).nullable().default(null),
  /** Paid through Polar and cancelled by the customer: runs to the period end, then stops. */
  cancelAtPeriodEnd: z.boolean().default(false),
});
export type Subscription = z.infer<typeof Subscription>;

/** A workspace's commercial state as one list row shows it. */
export const SubscriptionState = z.enum([
  "active",
  "expiring",
  "grace",
  "lapsed",
  "suspended",
  "cancelled",
  "trialing",
  "none",
]);
export type SubscriptionState = z.infer<typeof SubscriptionState>;

export const SubscriptionRow = z.object({
  workspaceId: WorkspaceId,
  workspaceName: z.string(),
  workspaceSlug: z.string(),
  state: SubscriptionState,
  subscription: Subscription.nullable(),
  trial: z.object({ planKey: z.string(), endsAt: z.coerce.date() }).nullable(),
});
export type SubscriptionRow = z.infer<typeof SubscriptionRow>;

export const SubscriptionListQuery = z.object({
  search: z.string().trim().max(200).optional(),
  state: SubscriptionState.optional(),
  plan: PlanKey.optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  after: z.string().max(64).optional(),
});
export type SubscriptionListQuery = z.infer<typeof SubscriptionListQuery>;

export const SubscriptionList = z.object({ rows: z.array(SubscriptionRow), hasMore: z.boolean() });
export type SubscriptionList = z.infer<typeof SubscriptionList>;

export const CreateSubscriptionRequest = z.object({
  planKey: PlanKey,
  interval: PlanInterval,
  /** The end of the first period. Must be in the future and within three years. */
  periodEnd: z.coerce.date(),
  reason: Reason,
});
export type CreateSubscriptionRequest = z.infer<typeof CreateSubscriptionRequest>;

export const ChangeSubscriptionPlanRequest = z.object({ planKey: PlanKey, reason: Reason });
export type ChangeSubscriptionPlanRequest = z.infer<typeof ChangeSubscriptionPlanRequest>;

export const ExtendSubscriptionRequest = z.object({
  days: z.number().int().min(1).max(SUBSCRIPTION_MAX_EXTEND_DAYS),
  reason: Reason,
});
export type ExtendSubscriptionRequest = z.infer<typeof ExtendSubscriptionRequest>;

/** Suspend, resume and cancel each take only a reason. */
export const SubscriptionReasonRequest = z.object({ reason: Reason });
export type SubscriptionReasonRequest = z.infer<typeof SubscriptionReasonRequest>;
