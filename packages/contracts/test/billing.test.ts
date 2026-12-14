import { describe, expect, test } from "vitest";
import {
  billingReturnUrl,
  isPolarSubscriptionEvent,
  newId,
  PolarSubscription,
  polarInterval,
  polarPlanPriceId,
  polarSubscriptionState,
  polarWorkspaceId,
} from "../src/index";

/** ADR-106 §4: how a Polar subscription maps onto the three stored states. */

const START = "2026-12-14T10:00:00.000Z";
const END = "2027-01-14T10:00:00.000Z";
const WS = newId("ws");
const PPR = newId("ppr");

const polar = (over: Record<string, unknown> = {}) =>
  PolarSubscription.parse({
    id: "6f9a3a0e-6f2b-4d39-9a85-2b0f3c1b2d11",
    created_at: START,
    modified_at: START,
    status: "active",
    recurring_interval: "month",
    current_period_start: START,
    current_period_end: END,
    cancel_at_period_end: false,
    ends_at: null,
    ended_at: null,
    product_id: "5c004217-a62a-4555-a2fb-45685e547e5e",
    metadata: { workspaceId: WS },
    customer: { id: "c1", external_id: WS, email: "buyer@example.test" },
    product: { id: "5c004217-a62a-4555-a2fb-45685e547e5e", metadata: { planPriceId: PPR, planKey: "starter" } },
    some_field_we_ignore: { nested: true },
    ...over,
  });

describe("polarSubscriptionState", () => {
  test.each([
    ["active", "active", false],
    ["trialing", "active", false],
    // past_due keeps its period end: grace and lapse come from the clock, as for a manual subscription.
    ["past_due", "active", false],
    ["paused", "suspended", false],
    ["unpaid", "cancelled", false],
    ["incomplete_expired", "cancelled", false],
    ["trial_ended", "cancelled", false],
  ] as const)("%s → %s", (status, stored, cancelAtPeriodEnd) => {
    const state = polarSubscriptionState(polar({ status }));
    expect(state).toEqual({
      kind: "apply",
      status: stored,
      currentPeriodStart: new Date(START),
      currentPeriodEnd: new Date(END),
      cancelAtPeriodEnd,
    });
  });

  test("incomplete grants nothing until the first payment goes through", () => {
    expect(polarSubscriptionState(polar({ status: "incomplete" }))).toEqual({ kind: "ignore", reason: "not_paid_yet" });
  });

  test("active and cancelled at the period end keeps running and says so", () => {
    const state = polarSubscriptionState(polar({ cancel_at_period_end: true }));
    expect(state).toMatchObject({ kind: "apply", status: "active", cancelAtPeriodEnd: true });
  });

  test("canceled but not ended runs to ends_at", () => {
    const endsAt = "2027-01-10T00:00:00.000Z";
    const state = polarSubscriptionState(polar({ status: "canceled", ends_at: endsAt }));
    expect(state).toEqual({
      kind: "apply",
      status: "active",
      currentPeriodStart: new Date(START),
      currentPeriodEnd: new Date(endsAt),
      cancelAtPeriodEnd: true,
    });
  });

  test("canceled and ended is cancelled", () => {
    const state = polarSubscriptionState(polar({ status: "canceled", ended_at: END }));
    expect(state).toMatchObject({ kind: "apply", status: "cancelled" });
  });
});

describe("matching a Polar subscription to Wakeelk", () => {
  test("the plan price comes from the product's metadata", () => {
    expect(polarPlanPriceId(polar())).toBe(PPR);
    expect(polarPlanPriceId(polar({ product: { id: "p", metadata: {} } }))).toBeUndefined();
    expect(polarPlanPriceId(polar({ product: { id: "p", metadata: { planPriceId: "ppr_nope" } } }))).toBeUndefined();
  });

  test("the workspace comes from the customer's external id, never the email", () => {
    expect(polarWorkspaceId(polar())).toBe(WS);
    expect(
      polarWorkspaceId(polar({ customer: { id: "c", external_id: null, email: "x@example.test" } })),
    ).toBeUndefined();
    expect(polarWorkspaceId(polar({ customer: { id: "c", external_id: "usr_123", email: "x@example.test" } }))).toBe(
      undefined,
    );
  });

  test("unknown fields are dropped, not stored on the parsed object", () => {
    expect(polar()).not.toHaveProperty("some_field_we_ignore");
  });

  test("intervals and event names", () => {
    expect(polarInterval("monthly")).toBe("month");
    expect(polarInterval("annual")).toBe("year");
    expect(isPolarSubscriptionEvent("subscription.revoked")).toBe(true);
    expect(isPolarSubscriptionEvent("order.paid")).toBe(false);
  });
});

describe("billingReturnUrl", () => {
  test("carries Polar's checkout placeholder only on success", () => {
    expect(billingReturnUrl("https://wakeelk.org", WS, true)).toBe(
      `https://wakeelk.org/w/${WS}/settings/billing?checkout={CHECKOUT_ID}`,
    );
    expect(billingReturnUrl("https://wakeelk.org", WS, false)).toBe(`https://wakeelk.org/w/${WS}/settings/billing`);
  });
});
