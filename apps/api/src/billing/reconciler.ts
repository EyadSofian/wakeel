import { type PlatformDb, polarSubscriptionRows, unappliedBillingEvents } from "@wakeel/db";
import { gaugeMetric } from "@wakeel/telemetry";
import type { PolarClient } from "./polar";
import { type BillingDrift, type BillingDriftKind, reconcilePolar } from "./reconcile";

/**
 * Runs the comparison of Polar with our subscriptions once a day (security audit F-06) and reports
 * every difference: one error log line each (ids and a code, never customer data) and the
 * `wakeel_billing_drift` gauge per kind, which an alert watches. Read-only, so a second api replica
 * running it too only repeats the report.
 */

export const RECONCILE_EVERY_MS = 24 * 60 * 60_000;
/** The first run waits for the api to settle and for webhooks queued during a deploy to arrive. */
export const RECONCILE_FIRST_AFTER_MS = 10 * 60_000;

const KINDS: BillingDriftKind[] = [
  "paid_without_plan",
  "missing_in_polar",
  "status_differs",
  "period_differs",
  "unreadable_in_polar",
  "event_not_applied",
];

export interface ReconcilerLogger {
  info(obj: object, msg: string): void;
  error(obj: object, msg: string): void;
}

export interface ReconcilerDeps {
  db: { platform: PlatformDb };
  polar: Pick<PolarClient, "listSubscriptions">;
  logger: ReconcilerLogger;
  now: () => Date;
}

/** One comparison. Throws only when Polar or the database cannot be read; the caller logs that. */
export async function reconcileOnce(deps: ReconcilerDeps): Promise<BillingDrift[]> {
  const [polar, local, events] = await Promise.all([
    deps.polar.listSubscriptions(),
    polarSubscriptionRows(deps.db.platform),
    unappliedBillingEvents(deps.db.platform),
  ]);
  const drift = reconcilePolar({ polar: polar.items, unreadable: polar.unreadable, local, events, now: deps.now() });
  for (const kind of KINDS) {
    gaugeMetric("wakeel_billing_drift", { reason: kind }, drift.filter((d) => d.kind === kind).length);
  }
  for (const d of drift) deps.logger.error(d, "billing differs from polar");
  deps.logger.info(
    { polar: polar.items.length, ours: local.length, unapplied: events.length, differences: drift.length },
    "billing compared with polar",
  );
  return drift;
}

/** Starts the daily run; the returned function stops it (on shutdown). */
export function startBillingReconciler(deps: ReconcilerDeps): () => void {
  let timer: NodeJS.Timeout | undefined;
  let stopped = false;
  const tick = async () => {
    try {
      await reconcileOnce(deps);
    } catch (error) {
      deps.logger.error({ err: error }, "billing comparison with polar failed");
    } finally {
      if (!stopped) timer = setTimeout(tick, RECONCILE_EVERY_MS);
      timer?.unref();
    }
  };
  timer = setTimeout(tick, RECONCILE_FIRST_AFTER_MS);
  timer.unref();
  return () => {
    stopped = true;
    if (timer !== undefined) clearTimeout(timer);
  };
}
