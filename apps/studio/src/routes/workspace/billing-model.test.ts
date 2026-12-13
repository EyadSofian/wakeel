import { FALLBACK_PUBLIC_PLANS, type PlanPrices, type WorkspaceBilling } from "@wakeel/contracts/browser";
import { describe, expect, test } from "vitest";
import {
  buyingPaused,
  CHECKOUT_POLL_MS,
  CHECKOUT_WAIT_MS,
  canCheckout,
  checkoutPhase,
  checkoutPollInterval,
  formatMoney,
  periodLine,
  planName,
  priceView,
} from "./billing-model";

const prices = (monthly: number | null, annual: number | null | "none"): PlanPrices => ({
  currency: "USD",
  monthly: { amountCents: monthly, contactSales: monthly === null },
  annual: annual === "none" ? null : { amountCents: annual, contactSales: annual === null },
});

const subscription = (
  over: Partial<NonNullable<WorkspaceBilling["subscription"]>> = {},
): NonNullable<WorkspaceBilling["subscription"]> => ({
  planKey: "business",
  planVersion: 1,
  interval: "monthly",
  status: "active",
  provider: "polar",
  currentPeriodEnd: new Date("2027-01-13T00:00:00Z"),
  cancelAtPeriodEnd: false,
  ...over,
});

describe("priceView", () => {
  test.each([
    ["monthly price", prices(20_000, 228_000), "monthly", { kind: "price", amountCents: 20_000, per: "month" }],
    [
      "yearly price with its monthly share and saving",
      prices(20_000, 228_000),
      "annual",
      { kind: "price", amountCents: 228_000, per: "year", perMonthCents: 19_000, savingPercent: 5 },
    ],
    [
      "yearly with no saving says none",
      prices(10_000, 120_000),
      "annual",
      { kind: "price", amountCents: 120_000, per: "year", savingPercent: null },
    ],
    ["a quote monthly", prices(null, null), "monthly", { kind: "contact" }],
    ["a quote yearly", prices(null, null), "annual", { kind: "contact" }],
    ["a yearly quote over a monthly price", prices(20_000, null), "annual", { kind: "contact" }],
    ["no yearly price", prices(20_000, "none"), "annual", { kind: "monthly-only" }],
    ["no yearly price, monthly chosen", prices(20_000, "none"), "monthly", { kind: "price", per: "month" }],
  ] as const)("%s", (_name, p, interval, expected) => {
    expect(priceView(p, interval)).toMatchObject(expected);
  });
});

describe("formatMoney", () => {
  test("whole amounts have no cents, others have two", () => {
    expect(formatMoney(20_000, "USD")).toBe("$200");
    expect(formatMoney(228_000, "USD")).toBe("$2,280");
    expect(formatMoney(19_050, "USD")).toBe("$190.50");
  });
});

describe("canCheckout", () => {
  test("not before the answer, not over a Polar subscription, otherwise yes", () => {
    expect(canCheckout(undefined)).toBe(false);
    expect(canCheckout({ configured: true, subscription: null })).toBe(true);
    expect(canCheckout({ configured: true, subscription: subscription({ provider: null }) })).toBe(true);
    expect(canCheckout({ configured: true, subscription: subscription() })).toBe(false);
  });
});

describe("checkoutPhase", () => {
  const start = 1_000_000;
  const unpaid: WorkspaceBilling = { configured: true, subscription: null };
  const manual: WorkspaceBilling = { configured: true, subscription: subscription({ provider: null }) };
  const paid: WorkspaceBilling = { configured: true, subscription: subscription() };

  test("nothing to say without the return from Polar", () => {
    expect(checkoutPhase(paid, false, start, start)).toBe("none");
  });
  test("waits for the webhook, and an admin-set plan is not the payment", () => {
    expect(checkoutPhase(undefined, true, start, start)).toBe("waiting");
    expect(checkoutPhase(unpaid, true, start, start + CHECKOUT_WAIT_MS - 1)).toBe("waiting");
    expect(checkoutPhase(manual, true, start, start + 5_000)).toBe("waiting");
  });
  test("done as soon as the api says Polar, even late", () => {
    expect(checkoutPhase(paid, true, start, start + 3_000)).toBe("done");
    expect(checkoutPhase(paid, true, start, start + CHECKOUT_WAIT_MS * 2)).toBe("done");
  });
  test("late after a minute without it", () => {
    expect(checkoutPhase(unpaid, true, start, start + CHECKOUT_WAIT_MS)).toBe("late");
  });
  test("buying pauses while a payment is unconfirmed", () => {
    expect(buyingPaused("waiting")).toBe(true);
    expect(buyingPaused("late")).toBe(true);
    expect(buyingPaused("none")).toBe(false);
    expect(buyingPaused("done")).toBe(false);
  });
  test("polls only while waiting", () => {
    expect(checkoutPollInterval("waiting")).toBe(CHECKOUT_POLL_MS);
    for (const phase of ["none", "done", "late"] as const) expect(checkoutPollInterval(phase)).toBe(false);
  });
});

describe("periodLine", () => {
  test.each([
    [subscription(), "renews"],
    [subscription({ cancelAtPeriodEnd: true }), "ends"],
    [subscription({ provider: null }), "runsUntil"],
    [subscription({ status: "cancelled" }), "ended"],
    [subscription({ status: "cancelled", provider: null }), "ended"],
  ] as const)("%o is %s", (s, line) => {
    expect(periodLine(s)).toBe(line);
  });
});

describe("planName", () => {
  const plans = FALLBACK_PUBLIC_PLANS.map((p) => (p.key === "starter" ? { ...p, nameAr: "المبتدئ" } : p));
  test("the catalogue's name, in Arabic when there is one", () => {
    expect(planName("starter", plans, "en")).toBe("Starter");
    expect(planName("starter", plans, "ar")).toBe("المبتدئ");
    expect(planName("business", plans, "ar")).toBe("Business");
  });
  test("a plan not on sale shows its key, readable", () => {
    expect(planName("pilot_plus", plans, "en")).toBe("Pilot plus");
  });
});
