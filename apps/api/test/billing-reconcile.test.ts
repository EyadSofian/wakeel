import { newId, PolarSubscription } from "@wakeel/contracts";
import { describe, expect, test } from "vitest";
import {
  type BillingDrift,
  type LocalPolarSubscription,
  RECONCILE_GRACE_MS,
  reconcilePolar,
} from "../src/billing/reconcile";

/** Security audit F-06: the daily comparison of Polar's subscriptions with ours. Pure, no network. */

const NOW = new Date("2026-12-20T12:00:00Z");
const DAY = 86_400_000;
const at = (ms: number) => new Date(NOW.getTime() + ms);
const OLD = at(-2 * RECONCILE_GRACE_MS);
const WS = newId("ws");
const PRICE = newId("ppr");
const END = at(20 * DAY);

const polar = (over: Record<string, unknown> = {}): PolarSubscription =>
  PolarSubscription.parse({
    id: "sub_polar_1",
    created_at: OLD.toISOString(),
    modified_at: OLD.toISOString(),
    status: "active",
    recurring_interval: "month",
    current_period_start: at(-10 * DAY).toISOString(),
    current_period_end: END.toISOString(),
    cancel_at_period_end: false,
    ends_at: null,
    ended_at: null,
    product_id: "prod_1",
    metadata: {},
    customer: { id: "cus_1", external_id: WS },
    product: { id: "prod_1", metadata: { planPriceId: PRICE } },
    ...over,
  });

const ours = (over: Partial<LocalPolarSubscription> = {}): LocalPolarSubscription => ({
  providerSubscriptionId: "sub_polar_1",
  workspaceId: WS,
  status: "active",
  currentPeriodEnd: END,
  cancelAtPeriodEnd: false,
  ...over,
});

const run = (
  p: PolarSubscription[],
  local: LocalPolarSubscription[],
  extra: Partial<Parameters<typeof reconcilePolar>[0]> = {},
) => reconcilePolar({ polar: p, unreadable: [], local, events: [], now: NOW, ...extra });

const kinds = (drift: BillingDrift[]) => drift.map((d) => d.kind);

describe("reconcilePolar", () => {
  test("matching sides report nothing", () => {
    expect(run([polar()], [ours()])).toEqual([]);
  });

  test("a paid Polar subscription with no row of ours is someone who paid for nothing", () => {
    expect(run([polar()], [])).toEqual([
      { kind: "paid_without_plan", subscriptionId: "sub_polar_1", workspaceId: WS, detail: "active" },
    ]);
  });

  test("cancelled in Polar while active here is a plan nobody pays for", () => {
    const ended = polar({ status: "canceled", ended_at: OLD.toISOString() });
    expect(kinds(run([ended], [ours()]))).toEqual(["status_differs"]);
  });

  test("revoked in Polar and missing here altogether is not a difference", () => {
    expect(run([polar({ status: "unpaid" })], [])).toEqual([]);
  });

  test("a live row Polar does not list is reported; a cancelled one is not", () => {
    expect(kinds(run([], [ours()]))).toEqual(["missing_in_polar"]);
    expect(run([], [ours({ status: "cancelled" })])).toEqual([]);
  });

  test("a different period end or cancel-at-period-end is reported", () => {
    expect(run([polar()], [ours({ currentPeriodEnd: at(50 * DAY) })])[0]?.detail).toBe("period_end");
    expect(run([polar()], [ours({ cancelAtPeriodEnd: true })])[0]?.detail).toBe("cancel_at_period_end");
    expect(run([polar()], [ours({ currentPeriodEnd: new Date(END.getTime() + 30_000) })])).toEqual([]);
  });

  test("a change Polar made in the grace window is still on its way, not a difference", () => {
    const fresh = polar({ modified_at: at(-60_000).toISOString(), status: "canceled", ended_at: NOW.toISOString() });
    expect(run([fresh], [ours()])).toEqual([]);
  });

  test("a payment that has not gone through grants nothing and is not a difference", () => {
    expect(run([polar({ status: "incomplete" })], [])).toEqual([]);
  });

  test("a pay-first purchase waits for its claim, then is reported once the window passes", () => {
    const intent = { metadata: { intentId: newId("cki") }, customer: { id: "cus_2", external_id: null } };
    expect(run([polar(intent)], [])).toEqual([]);
    const stale = polar({ ...intent, created_at: at(-8 * DAY).toISOString(), modified_at: at(-8 * DAY).toISOString() });
    expect(run([stale], [])).toEqual([{ kind: "paid_without_plan", subscriptionId: "sub_polar_1", detail: "active" }]);
  });

  test("unreadable Polar items are reported and not mistaken for missing", () => {
    expect(kinds(run([], [ours()], { unreadable: ["sub_polar_1"] }))).toEqual(["unreadable_in_polar"]);
  });

  test("a stored delivery that was not applied is reported by its code, never its payload", () => {
    const events = [
      { webhookId: "msg_1", eventType: "subscription.active", receivedAt: OLD, errorCode: "billing_event_unmatched" },
      { webhookId: "msg_2", eventType: "subscription.updated", receivedAt: at(-1000), errorCode: null },
    ];
    expect(run([], [], { events })).toEqual([
      { kind: "event_not_applied", webhookId: "msg_1", detail: "billing_event_unmatched" },
    ]);
  });
});
