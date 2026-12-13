import { describe, expect, test } from "vitest";
import {
  CreatePlanRequest,
  FALLBACK_PUBLIC_PLANS,
  PLAN_CATALOG_V1,
  PlanDraftBody,
  PlanPrice,
  PublicPlansResponse,
} from "../src/index";

const valid = {
  name: "Starter",
  nameAr: "",
  description: "",
  descriptionAr: null,
  limits: { agents: 5, workspaces: 1, members: 5, turnsPerMonth: 10_000, storageBytes: 1 },
  capabilities: { agency: false, templates: false, evaluations: false, whiteLabel: false, modelTier: "standard" },
  isPublic: true,
  sortOrder: 10,
  prices: { currency: "USD", monthly: { amountCents: 100, contactSales: false }, annual: null },
};

describe("plan prices", () => {
  test.each([
    [{ amountCents: 100, contactSales: false }, true],
    [{ amountCents: null, contactSales: true }, true],
    [{ amountCents: 100, contactSales: true }, false],
    [{ amountCents: null, contactSales: false }, false],
    [{ amountCents: -1, contactSales: false }, false],
    [{ amountCents: 1.5, contactSales: false }, false],
  ])("%j parses: %s", (price, ok) => {
    expect(PlanPrice.safeParse(price).success).toBe(ok);
  });
});

describe("plan drafts", () => {
  test("an empty Arabic name is stored as none", () => {
    expect(PlanDraftBody.parse(valid).nameAr).toBeNull();
  });

  test.each([
    ["Starter", false],
    ["has-dash", false],
    ["versions", false],
    ["starter_2", true],
  ])("key %s accepted: %s", (key, ok) => {
    expect(CreatePlanRequest.safeParse({ ...valid, key }).success).toBe(ok);
  });

  test("a currency is three capital letters", () => {
    expect(PlanDraftBody.safeParse({ ...valid, prices: { ...valid.prices, currency: "usd" } }).success).toBe(false);
  });
});

describe("the fallback the public site renders (ADR-098 §3)", () => {
  test("is the seeded catalogue, in the public shape", () => {
    expect(PublicPlansResponse.parse({ plans: FALLBACK_PUBLIC_PLANS }).plans).toHaveLength(PLAN_CATALOG_V1.length);
    for (const plan of PLAN_CATALOG_V1) {
      const fallback = FALLBACK_PUBLIC_PLANS.find((p) => p.key === plan.key);
      expect(fallback?.prices.monthly.amountCents).toBe(plan.monthlyCents);
      expect(fallback?.prices.annual?.amountCents).toBe(plan.annualCents);
      expect(fallback?.limits).toEqual(plan.limits);
    }
  });
});
