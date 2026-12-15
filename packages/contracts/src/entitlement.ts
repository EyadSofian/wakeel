import { type SubscriptionFacts, subscriptionEntitles } from "./subscriptions";

/**
 * Trials and entitlement (ADR-078 §§5–7).
 *
 * Two rules shape everything here.
 *
 * **Entitlement is derived, never asserted.** It is a function of stored rows — the active trial,
 * the live grants, and the cached plan — and never of anything the browser sends. `EntitlementInput`
 * has no field a client could set.
 *
 * **Time comes from the server.** `trialEndsAt` takes the server's `now` and a duration from
 * configuration. Whether a trial is live is derived by comparing `now` with `ends_at`, not by
 * reading the status column, so a janitor that never runs cannot extend anyone's access.
 */

/** The owner's decision of 2026-12-10, and the default for a new trial: 48 hours. */
export const DEFAULT_TRIAL_SECONDS = 48 * 60 * 60;

/** The longest a trial may be, including every extension. A ceiling on operator error. */
export const TRIAL_EXTENSION_MAX_TOTAL_SECONDS = 14 * 24 * 60 * 60;

/** How many separate extensions one trial may receive. */
export const TRIAL_EXTENSION_MAX_COUNT = 3;

/** The longest duration a trial may ever be created with, whatever configuration says. */
const TRIAL_SECONDS_CEILING = 90 * 24 * 60 * 60;

export type TrialStatus = "active" | "expired" | "terminated" | "converted";

export interface TrialRecord {
  id: string;
  workspaceId: string;
  planKey: string;
  /** ADR-098: the version the trial started on. Missing for trials older than migration 0034. */
  planVersion?: number;
  status: TrialStatus;
  startedAt: Date;
  endsAt: Date;
  originalEndsAt: Date;
  extendedSeconds: number;
  extensionCount: number;
}

/** A non-payment entitlement grant, reduced to what deciding entitlement needs. */
export interface GrantRecord {
  planKey: string;
  planVersion?: number;
  grantedAt: Date;
  expiresAt: Date | undefined;
  revokedAt: Date | undefined;
}

export interface EntitlementInput {
  /** `workspaces.plan`: a cache, used only when no subscription, trial or grant applies. */
  workspacePlan: string;
  /** ADR-098 §4: the workspace's live (not cancelled) subscription, if it has one. */
  subscription: SubscriptionFacts | undefined;
  trial: TrialRecord | undefined;
  grants: readonly GrantRecord[];
}

export interface Entitlement {
  planKey: string;
  /**
   * The catalogue version whose limits apply (ADR-098 §1). Missing means "the published version of
   * the key, else its newest non-draft version": the cached plan, and trials older than 0034.
   */
  planVersion?: number;
  /** Which input decided it, so the Back Office can say why without guessing. */
  source: "grant" | "subscription" | "trial" | "plan" | "none";
  /** Set only when a live trial is what is entitling, so the interface can show the deadline. */
  trialEndsAt: Date | undefined;
}

/**
 * When a trial created now would end.
 *
 * Refuses a duration that is not a sane positive number of seconds. The duration comes from
 * configuration rather than from a request, but validating it here means a mis-set setting fails
 * loudly instead of minting an endless trial.
 */
export function trialEndsAt(now: Date, seconds: number): Date {
  if (!Number.isFinite(seconds) || !Number.isInteger(seconds)) {
    throw new Error(`A trial duration must be a whole number of seconds: got ${seconds}`);
  }
  if (seconds <= 0) throw new Error(`A trial duration must be positive: got ${seconds}`);
  if (seconds > TRIAL_SECONDS_CEILING) {
    throw new Error(`A trial duration may not exceed ${TRIAL_SECONDS_CEILING} seconds: got ${seconds}`);
  }
  return new Date(now.getTime() + seconds * 1000);
}

/**
 * Whether this trial is entitling anything right now.
 *
 * Derived from the clock, so an un-swept `active` row stops granting access at `ends_at`. The
 * boundary is exclusive: at exactly `ends_at` the trial is over.
 */
export function trialIsLive(trial: TrialRecord | undefined, now: Date): boolean {
  if (trial === undefined) return false;
  if (trial.status !== "active") return false;
  return now.getTime() < trial.endsAt.getTime();
}

/** Whether a grant is entitling right now: granted, not revoked, not expired. */
const grantIsLive = (grant: GrantRecord, now: Date): boolean => {
  if (grant.revokedAt !== undefined && grant.revokedAt.getTime() <= now.getTime()) return false;
  if (grant.expiresAt !== undefined && grant.expiresAt.getTime() <= now.getTime()) return false;
  return grant.grantedAt.getTime() <= now.getTime();
};

/**
 * What this workspace is entitled to.
 *
 * Order: grant, then subscription, then trial, then the cached plan. A grant outranks a trial: it is the deliberate, audited override, so an operator who has just
 * given a customer a paid plan should not have to wait for a trial to lapse. Below both, the cached
 * `workspaces.plan`. Expiry of either restricts capability only — it deletes nothing and does not
 * touch membership.
 */
export function entitlementOf(input: EntitlementInput, now: Date): Entitlement {
  const live = input.grants.filter((g) => grantIsLive(g, now));
  if (live.length > 0) {
    // The most recently granted one wins, so a newer decision supersedes an older one.
    const newest = live.reduce((a, b) => (b.grantedAt.getTime() >= a.grantedAt.getTime() ? b : a));
    return { planKey: newest.planKey, planVersion: newest.planVersion, source: "grant", trialEndsAt: undefined };
  }

  // ADR-098 §4: an administrator-set subscription, within its period and grace. Suspension does not
  // change the plan: it stops turns, which admission decides separately (`subscriptionBlock`).
  if (input.subscription !== undefined && subscriptionEntitles(input.subscription, now)) {
    const sub = input.subscription;
    return { planKey: sub.planKey, planVersion: sub.planVersion, source: "subscription", trialEndsAt: undefined };
  }

  if (trialIsLive(input.trial, now)) {
    const trial = input.trial as TrialRecord;
    return { planKey: trial.planKey, planVersion: trial.planVersion, source: "trial", trialEndsAt: trial.endsAt };
  }

  if (input.workspacePlan !== "free") {
    return { planKey: input.workspacePlan, source: "plan", trialEndsAt: undefined };
  }

  return { planKey: "free", source: "none", trialEndsAt: undefined };
}

export type ExtensionDecision = { allowed: true } | { allowed: false; reason: string };

/**
 * Whether this trial may be extended by this many seconds.
 *
 * Bounded on both axes — total added time and number of extensions — so a mis-click or a repeated
 * request cannot turn a 48-hour trial into a year.
 */
export function extensionDecision(trial: TrialRecord, seconds: number): ExtensionDecision {
  if (trial.status !== "active") {
    return { allowed: false, reason: `A ${trial.status} trial cannot be extended. Activate a new trial instead.` };
  }
  if (!Number.isFinite(seconds) || !Number.isInteger(seconds) || seconds <= 0) {
    return { allowed: false, reason: "An extension must be a positive whole number of seconds." };
  }
  if (trial.extensionCount >= TRIAL_EXTENSION_MAX_COUNT) {
    return {
      allowed: false,
      reason: `This trial has already been extended ${TRIAL_EXTENSION_MAX_COUNT} times, which is the limit.`,
    };
  }
  if (trial.extendedSeconds + seconds > TRIAL_EXTENSION_MAX_TOTAL_SECONDS) {
    const hours = Math.floor(TRIAL_EXTENSION_MAX_TOTAL_SECONDS / 3600);
    return { allowed: false, reason: `A trial may be extended by ${hours} hours in total, and this would exceed it.` };
  }
  return { allowed: true };
}
