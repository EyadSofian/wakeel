import { describe, expect, test } from "vitest";
import {
  CreateSubscriptionRequest,
  entitlementOf,
  type SubscriptionFacts,
  subscriptionBlock,
  subscriptionEntitles,
  subscriptionPhase,
} from "../src/index";

const DAY = 86_400_000;
const NOW = new Date("2026-12-13T12:00:00.000Z");
const sub = (over: Partial<SubscriptionFacts> = {}): SubscriptionFacts => ({
  planKey: "business",
  planVersion: 2,
  status: "active",
  currentPeriodEnd: new Date(NOW.getTime() + 60 * DAY),
  ...over,
});
const ends = (days: number) => new Date(NOW.getTime() + days * DAY);

describe("a subscription's phase is derived from the clock (ADR-098 §4)", () => {
  test.each([
    [60, "active"],
    [14, "expiring"],
    [0.5, "expiring"],
    [0, "grace"],
    [-13.9, "grace"],
    [-14, "lapsed"],
    [-100, "lapsed"],
  ] as const)("period ending in %s days is %s", (days, phase) => {
    expect(subscriptionPhase(sub({ currentPeriodEnd: ends(days) }), NOW)).toBe(phase);
  });

  test("a stored suspension or cancellation wins over the clock", () => {
    expect(subscriptionPhase(sub({ status: "suspended" }), NOW)).toBe("suspended");
    expect(subscriptionPhase(sub({ status: "cancelled", currentPeriodEnd: ends(-100) }), NOW)).toBe("cancelled");
  });
});

describe("what a subscription allows", () => {
  test("it entitles through grace, and a suspended one keeps its plan", () => {
    expect(subscriptionEntitles(sub({ currentPeriodEnd: ends(-3) }), NOW)).toBe(true);
    expect(subscriptionEntitles(sub({ status: "suspended" }), NOW)).toBe(true);
    expect(subscriptionEntitles(sub({ currentPeriodEnd: ends(-20) }), NOW)).toBe(false);
    expect(subscriptionEntitles(sub({ status: "cancelled" }), NOW)).toBe(false);
    expect(subscriptionEntitles(undefined, NOW)).toBe(false);
  });

  test("suspended and lapsed workspaces run no turns, each with its own code", () => {
    expect(subscriptionBlock(sub({ status: "suspended" }), NOW)).toBe("workspace_suspended");
    expect(subscriptionBlock(sub({ currentPeriodEnd: ends(-20) }), NOW)).toBe("subscription_lapsed");
    expect(subscriptionBlock(sub({ currentPeriodEnd: ends(-3) }), NOW)).toBeUndefined();
    expect(subscriptionBlock(sub({ status: "cancelled" }), NOW)).toBeUndefined();
    expect(subscriptionBlock(undefined, NOW)).toBeUndefined();
  });
});

describe("entitlement order: grant, subscription, trial, plan", () => {
  const base = { workspacePlan: "starter", subscription: undefined, trial: undefined, grants: [] };
  const trial = {
    id: "trl_00000000000000000000000001",
    workspaceId: "ws_00000000000000000000000001",
    planKey: "agency",
    status: "active" as const,
    startedAt: ends(-1),
    endsAt: ends(1),
    originalEndsAt: ends(1),
    extendedSeconds: 0,
    extensionCount: 0,
  };

  test("a subscription outranks a trial and the cached plan, with its version", () => {
    expect(entitlementOf({ ...base, subscription: sub(), trial }, NOW)).toMatchObject({
      planKey: "business",
      planVersion: 2,
      source: "subscription",
    });
  });

  test("a grant outranks a subscription", () => {
    const grant = {
      planKey: "agency",
      planVersion: 1,
      grantedAt: ends(-1),
      expiresAt: undefined,
      revokedAt: undefined,
    };
    expect(entitlementOf({ ...base, subscription: sub(), grants: [grant] }, NOW).source).toBe("grant");
  });

  test("a lapsed subscription falls through to the trial, then the plan", () => {
    const lapsed = sub({ currentPeriodEnd: ends(-20) });
    expect(entitlementOf({ ...base, subscription: lapsed, trial }, NOW).source).toBe("trial");
    expect(entitlementOf({ ...base, subscription: lapsed }, NOW).source).toBe("plan");
  });
});

describe("requests", () => {
  test("every action needs a reason of at least 8 characters", () => {
    const ok = { planKey: "business", interval: "monthly", periodEnd: "2027-01-13T00:00:00Z", reason: "Pilot deal." };
    expect(CreateSubscriptionRequest.safeParse(ok).success).toBe(true);
    expect(CreateSubscriptionRequest.safeParse({ ...ok, reason: "short" }).success).toBe(false);
    expect(CreateSubscriptionRequest.safeParse({ ...ok, planKey: "Standard" }).success).toBe(false);
  });
});
