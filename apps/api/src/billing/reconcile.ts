import {
  type PolarSubscription,
  polarIntentId,
  polarSubscriptionState,
  polarWorkspaceId,
  type SubscriptionStatus,
} from "@wakeel/contracts";

/**
 * The daily comparison of Polar's subscriptions with ours (security audit F-06, ADR-106 §4).
 *
 * Webhooks are the only writer of Polar-paid rows. When a delivery never arrives, arrives while the
 * api is down past Polar's retries, or cannot be matched, nothing else would notice: a customer pays
 * and has no plan, or cancels or is refunded and keeps one. This finds those differences. It only
 * reads: fixing a row stays with a person, through Polar's redelivery or the Back Office (runbook).
 */

/** One Polar-paid row of ours, as the comparison needs it. */
export interface LocalPolarSubscription {
  providerSubscriptionId: string;
  workspaceId: string;
  status: SubscriptionStatus;
  currentPeriodEnd: Date;
  cancelAtPeriodEnd: boolean;
}

/** A stored delivery that has not been applied. Never its payload: that holds the customer's email. */
export interface UnappliedBillingEvent {
  webhookId: string;
  eventType: string;
  receivedAt: Date;
  errorCode: string | null;
}

export type BillingDriftKind =
  /** Polar says paid and running; we have no row for it. */
  | "paid_without_plan"
  /** We hold a live row Polar does not list at all. */
  | "missing_in_polar"
  /** Both have it, in different states (for example cancelled in Polar, active here). */
  | "status_differs"
  /** Same state, different period end or cancel-at-period-end. */
  | "period_differs"
  /** A Polar subscription the reducer could not read. */
  | "unreadable_in_polar"
  /** A delivery stored but not applied: unmatched, or never finished. */
  | "event_not_applied";

export interface BillingDrift {
  kind: BillingDriftKind;
  subscriptionId?: string;
  workspaceId?: string;
  webhookId?: string;
  /** A code or short state words, never customer data. */
  detail?: string;
}

export interface ReconcileInput {
  polar: PolarSubscription[];
  /** Ids Polar listed that did not parse. */
  unreadable: string[];
  local: LocalPolarSubscription[];
  events: UnappliedBillingEvent[];
  now: Date;
}

/** A change Polar made this recently may still be on its way as a webhook: not a difference yet. */
export const RECONCILE_GRACE_MS = 30 * 60_000;
/** A pay-first purchase waits this long for its buyer to claim it (CHECKOUT_INTENT_DAYS). */
const CLAIM_WINDOW_MS = 7 * 86_400_000;
/** Period ends are compared to the minute: Polar and Postgres round differently. */
const PERIOD_TOLERANCE_MS = 60_000;

/**
 * Compares Polar's subscriptions with ours and lists every difference. Pure, so it is tested
 * table-driven; the caller fetches both sides and reports the result.
 */
export function reconcilePolar(input: ReconcileInput): BillingDrift[] {
  const { now } = input;
  const drift: BillingDrift[] = [];
  const settled = (at: Date) => now.getTime() - at.getTime() >= RECONCILE_GRACE_MS;
  const ours = new Map(input.local.map((row) => [row.providerSubscriptionId, row]));
  const listed = new Set<string>([...input.unreadable]);

  for (const id of input.unreadable) drift.push({ kind: "unreadable_in_polar", subscriptionId: id });

  for (const sub of input.polar) {
    listed.add(sub.id);
    if (!settled(sub.modified_at ?? sub.created_at)) continue;
    const state = polarSubscriptionState(sub);
    const row = ours.get(sub.id);
    if (state.kind === "ignore") continue;

    if (row === undefined) {
      if (state.status === "cancelled") continue;
      // A pay-first purchase with no workspace yet is held for its buyer to claim; only once the
      // claim window has passed is it someone who paid for nothing.
      const awaitingClaim =
        polarWorkspaceId(sub) === undefined &&
        polarIntentId(sub) !== undefined &&
        now.getTime() - sub.created_at.getTime() < CLAIM_WINDOW_MS;
      if (awaitingClaim) continue;
      const workspaceId = polarWorkspaceId(sub);
      drift.push({
        kind: "paid_without_plan",
        subscriptionId: sub.id,
        ...(workspaceId === undefined ? {} : { workspaceId }),
        detail: sub.status,
      });
      continue;
    }

    if (row.status !== state.status) {
      drift.push({
        kind: "status_differs",
        subscriptionId: sub.id,
        workspaceId: row.workspaceId,
        detail: `polar ${sub.status}, ours ${row.status}`,
      });
      continue;
    }
    if (row.status === "cancelled") continue;
    const endsApart = Math.abs(row.currentPeriodEnd.getTime() - state.currentPeriodEnd.getTime());
    if (endsApart > PERIOD_TOLERANCE_MS || row.cancelAtPeriodEnd !== state.cancelAtPeriodEnd) {
      drift.push({
        kind: "period_differs",
        subscriptionId: sub.id,
        workspaceId: row.workspaceId,
        detail: endsApart > PERIOD_TOLERANCE_MS ? "period_end" : "cancel_at_period_end",
      });
    }
  }

  for (const row of input.local) {
    if (row.status === "cancelled" || listed.has(row.providerSubscriptionId)) continue;
    drift.push({ kind: "missing_in_polar", subscriptionId: row.providerSubscriptionId, workspaceId: row.workspaceId });
  }

  for (const event of input.events) {
    if (!settled(event.receivedAt)) continue;
    drift.push({
      kind: "event_not_applied",
      webhookId: event.webhookId,
      detail: event.errorCode ?? event.eventType,
    });
  }

  return drift;
}
