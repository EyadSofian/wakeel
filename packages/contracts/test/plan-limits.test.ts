import { describe, expect, test } from "vitest";
import { tierAllows } from "../src/models";
import { PLAN_CATALOG_V1, PlanCapabilities, PlanLimits, quotaPeriod, withinLimit } from "../src/plan-limits";

describe("plan catalogue", () => {
  test("every plan parses, annual is 5% off twelve months, and only agents may be uncapped", () => {
    for (const plan of PLAN_CATALOG_V1) {
      expect(PlanLimits.parse(plan.limits)).toEqual(plan.limits);
      expect(PlanCapabilities.parse(plan.capabilities)).toEqual(plan.capabilities);
      expect(plan.annualCents).toBe(Math.round(plan.monthlyCents * 12 * 0.95));
      for (const [k, v] of Object.entries(plan.limits)) if (v === null) expect(k).toBe("agents");
    }
    expect(PLAN_CATALOG_V1.map((p) => p.monthlyCents)).toEqual([20_000, 40_000, 60_000]);
  });

  test("limits refuse a negative or fractional value", () => {
    expect(PlanLimits.safeParse({ ...PLAN_CATALOG_V1[0].limits, members: -1 }).success).toBe(false);
    expect(PlanLimits.safeParse({ ...PLAN_CATALOG_V1[0].limits, turnsPerMonth: 1.5 }).success).toBe(false);
  });

  test("periods are UTC months and null means no cap", () => {
    expect(quotaPeriod(new Date("2026-12-31T23:59:59Z"))).toBe("2026-12");
    expect(quotaPeriod(new Date("2027-01-01T00:00:00Z"))).toBe("2027-01");
    expect(withinLimit(4, 1, 5)).toBe(true);
    expect(withinLimit(5, 1, 5)).toBe(false);
    expect(withinLimit(10_000, 1, null)).toBe(true);
  });

  test("each plan names the highest model tier it includes (ADR-088 §3.3)", () => {
    expect(PLAN_CATALOG_V1.map((p) => [p.key, p.capabilities.modelTier])).toEqual([
      ["starter", "standard"],
      ["business", "advanced"],
      ["agency", "premium"],
    ]);
    // A plan stored before ADR-088 has no tier: it gets the lowest, never the highest.
    expect(PlanCapabilities.parse({}).modelTier).toBe("standard");
  });

  test("a plan includes its own tier and every tier below it; no plan means no gate", () => {
    expect(tierAllows("standard", "standard")).toBe(true);
    expect(tierAllows("standard", "advanced")).toBe(false);
    expect(tierAllows("advanced", "standard")).toBe(true);
    expect(tierAllows("advanced", "premium")).toBe(false);
    expect(tierAllows("premium", "premium")).toBe(true);
    expect(tierAllows(null, "premium")).toBe(true);
  });
});
