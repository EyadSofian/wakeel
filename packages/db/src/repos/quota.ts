import {
  AppError,
  type ModelTier,
  PlanCapabilities,
  PlanLimits,
  type QuotaResource,
  type QuotaStatus,
  quotaPeriod,
  withinLimit,
} from "@wakeel/contracts";
import { and, count, eq, gt, isNull, sql, sum } from "drizzle-orm";
import type { Tx } from "../client";
import { plans, quotaTurns } from "../schema/back-office";
import { bots } from "../schema/bots";
import { files } from "../schema/kb";
import { invitations, memberships } from "../schema/platform";
import { currentWorkspace } from "./scope";
import { loadEntitlement } from "./trials";

/**
 * Quotas (ADR-085 §2.3): what the current workspace's plan allows and how much of it is used. Every
 * function runs inside `withWorkspace`; the counts are tenant queries under RLS.
 *
 * A workspace whose effective plan is not a published plan in the catalogue (pilots on `free`,
 * legacy workspaces) is **not enforced**: nothing it already does starts failing because plans
 * exist. Limits apply once a workspace is on Starter, Business or Agency, by trial, grant or plan.
 */

/** The limits of the workspace's effective plan, or `null` when nothing is enforced. */
export async function effectiveLimits(tx: Tx, now: Date): Promise<{ planKey: string; limits: PlanLimits | null }> {
  const entitlement = await loadEntitlement(tx, now);
  const [plan] = await tx
    .select({ limits: plans.limits })
    .from(plans)
    .where(and(eq(plans.key, entitlement.planKey), eq(plans.status, "published")))
    .limit(1);
  if (!plan) return { planKey: entitlement.planKey, limits: null };
  const parsed = PlanLimits.safeParse(plan.limits);
  // A published plan with limits that do not parse is a catalogue error: refuse loudly rather than
  // silently letting everything through.
  if (!parsed.success)
    throw new AppError("internal_error", {}, { detail: `plan ${entitlement.planKey} limits invalid` });
  return { planKey: entitlement.planKey, limits: parsed.data };
}

async function usedAgents(tx: Tx): Promise<number> {
  const [row] = await tx.select({ n: count() }).from(bots).where(isNull(bots.archivedAt));
  return Number(row?.n ?? 0);
}

/** Members plus invitations still waiting, so inviting cannot overshoot the seat count. */
async function usedMembers(tx: Tx, now: Date): Promise<number> {
  const [m] = await tx.select({ n: count() }).from(memberships);
  const [i] = await tx
    .select({ n: count() })
    .from(invitations)
    .where(and(isNull(invitations.acceptedAt), isNull(invitations.revokedAt), gt(invitations.expiresAt, now)));
  return Number(m?.n ?? 0) + Number(i?.n ?? 0);
}

/** Bytes of every file announced or stored; a pending upload already holds its space. */
async function usedStorage(tx: Tx): Promise<number> {
  const [row] = await tx.select({ n: sum(files.size) }).from(files);
  return Number(row?.n ?? 0);
}

async function usedTurns(tx: Tx, period: string): Promise<number> {
  const [row] = await tx.select({ n: count() }).from(quotaTurns).where(eq(quotaTurns.period, period));
  return Number(row?.n ?? 0);
}

/** Where the workspace stands: the usage meters and the quota endpoint read this. */
export async function quotaStatus(tx: Tx, now: Date): Promise<QuotaStatus> {
  const { planKey, limits } = await effectiveLimits(tx, now);
  const period = quotaPeriod(now);
  return {
    planKey,
    enforced: limits !== null,
    period,
    limits,
    used: {
      agents: await usedAgents(tx),
      members: await usedMembers(tx, now),
      storageBytes: await usedStorage(tx),
      turnsPerMonth: await usedTurns(tx, period),
    },
  };
}

/**
 * Serialises quota checks for one workspace inside the transaction, so two requests cannot both
 * take the last unit. Released at commit or rollback.
 */
async function lockWorkspaceQuota(tx: Tx): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext('quota:' || ${currentWorkspace}))`);
}

const RESOURCE_LABEL: Record<QuotaResource, string> = {
  agents: "agents",
  members: "team members",
  storageBytes: "bytes of storage",
  turnsPerMonth: "AI turns a month",
};

/**
 * Refuses an action that would take the workspace over its plan's limit. Call it in the same
 * transaction as the insert it guards; the advisory lock makes check-then-insert atomic.
 */
export async function assertWithinPlan(
  tx: Tx,
  resource: Exclude<QuotaResource, "turnsPerMonth">,
  adding: number,
  now: Date,
): Promise<void> {
  const { limits } = await effectiveLimits(tx, now);
  if (!limits) return;
  await lockWorkspaceQuota(tx);
  const used =
    resource === "agents"
      ? await usedAgents(tx)
      : resource === "members"
        ? await usedMembers(tx, now)
        : await usedStorage(tx);
  const limit = limits[resource];
  if (!withinLimit(used, adding, limit)) {
    throw new AppError("plan_limit_reached", { limit: String(limit), resource: RESOURCE_LABEL[resource] });
  }
}

/**
 * Counts one accepted live message against the month's allowance, once per inbound event.
 * Returns whether the turn is within the allowance; a repeat of the same event is always "yes"
 * and adds nothing. Emulator and eval traffic must not call this (CLAUDE.md §9).
 */
export async function reserveTurn(tx: Tx, eventId: string, now: Date): Promise<{ allowed: boolean; used: number }> {
  const period = quotaPeriod(now);
  const { limits } = await effectiveLimits(tx, now);
  await lockWorkspaceQuota(tx);
  const [existing] = await tx
    .select({ eventId: quotaTurns.eventId })
    .from(quotaTurns)
    .where(eq(quotaTurns.eventId, eventId))
    .limit(1);
  const used = await usedTurns(tx, period);
  if (existing) return { allowed: true, used };
  if (limits && !withinLimit(used, 1, limits.turnsPerMonth)) return { allowed: false, used };
  await tx.insert(quotaTurns).values({ workspaceId: currentWorkspace, period, eventId });
  return { allowed: true, used: used + 1 };
}

/** The capability flags of the workspace's effective plan; a plan outside the catalogue has none. */
export async function effectiveCapabilities(tx: Tx, now: Date): Promise<PlanCapabilities> {
  const entitlement = await loadEntitlement(tx, now);
  const [plan] = await tx
    .select({ capabilities: plans.capabilities })
    .from(plans)
    .where(and(eq(plans.key, entitlement.planKey), eq(plans.status, "published")))
    .limit(1);
  return PlanCapabilities.parse(plan?.capabilities ?? {});
}

/**
 * The most expensive model tier the workspace's plan includes (ADR-088 §3.3), or `null` when the
 * effective plan is not in the catalogue (pilots, legacy): like every other limit, nothing is gated.
 */
export async function effectiveModelTier(tx: Tx, now: Date): Promise<ModelTier | null> {
  const entitlement = await loadEntitlement(tx, now);
  const [plan] = await tx
    .select({ capabilities: plans.capabilities })
    .from(plans)
    .where(and(eq(plans.key, entitlement.planKey), eq(plans.status, "published")))
    .limit(1);
  return plan ? PlanCapabilities.parse(plan.capabilities).modelTier : null;
}
