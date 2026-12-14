import {
  type BillingOrder,
  FALLBACK_PUBLIC_PLANS,
  type PlanPrices,
  type WorkspaceBilling,
} from "@wakeel/contracts/browser";
import { describe, expect, test } from "vitest";
import {
  buyingPaused,
  CHECKOUT_POLL_MS,
  CHECKOUT_WAIT_MS,
  canCheckout,
  checkoutPhase,
  checkoutPollInterval,
  demoLeft,
  FRESH_ORDER_MS,
  formatMoney,
  freshInvoice,
  invoicePdfUrl,
  type OrderStatus,
  orderStatus,
  type PlanState,
  periodLine,
  planName,
  planState,
  priceView,
  shownDemo,
  showsPayments,
} from "./billing-model";

const prices = (monthly: number | null, annual: number | null | "none"): PlanPrices => ({
  currency: "USD",
  monthly: { amountCents: monthly, contactSales: monthly === null },
  annual: annual === "none" ? null : { amountCents: annual, contactSales: annual === null },
});

const NOW = new Date("2026-12-14T12:00:00Z").getTime();
const AFTER_END = new Date("2027-01-14T00:00:00Z").getTime();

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
    expect(canCheckout({ configured: true, subscription: null, trial: null })).toBe(true);
    expect(canCheckout({ configured: true, subscription: subscription({ provider: null }), trial: null })).toBe(true);
    expect(canCheckout({ configured: true, subscription: subscription(), trial: null })).toBe(false);
  });
});

describe("checkoutPhase", () => {
  const start = 1_000_000;
  const unpaid: WorkspaceBilling = { configured: true, subscription: null, trial: null };
  const manual: WorkspaceBilling = { configured: true, subscription: subscription({ provider: null }), trial: null };
  const paid: WorkspaceBilling = { configured: true, subscription: subscription(), trial: null };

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
    expect(periodLine(s, NOW)).toBe(line);
  });
  test("a cancelled Polar plan whose paid period is over reads as ended", () => {
    expect(periodLine(subscription({ cancelAtPeriodEnd: true }), AFTER_END)).toBe("ended");
  });
});

describe("planState", () => {
  test.each<[string, NonNullable<WorkspaceBilling["subscription"]>, number, PlanState]>([
    ["paying and renewing", subscription(), NOW, "active"],
    ["cancelled in the portal, still paid for", subscription({ cancelAtPeriodEnd: true }), NOW, "cancels"],
    ["cancelled in the portal, period over", subscription({ cancelAtPeriodEnd: true }), AFTER_END, "ended"],
    ["cancelled", subscription({ status: "cancelled" }), NOW, "ended"],
    ["suspended by the Back Office", subscription({ status: "suspended" }), NOW, "suspended"],
    ["arranged by our team", subscription({ provider: null }), NOW, "active"],
    // Only Polar's portal cancels at the period end; an arranged plan's end is the Back Office's.
    ["arranged, flagged to end", subscription({ provider: null, cancelAtPeriodEnd: true }), NOW, "active"],
  ])("%s", (_name, s, now, state) => {
    expect(planState(s, now)).toBe(state);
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

describe("orderStatus", () => {
  const order = (over: Partial<BillingOrder>): BillingOrder => ({
    id: "ord_1",
    createdAt: new Date("2026-12-01T00:00:00Z"),
    description: "Business (monthly)",
    totalAmount: 20_000,
    refundedAmount: 0,
    currency: "usd",
    status: "paid",
    paid: true,
    invoiceNumber: "WK-0001",
    ...over,
  });

  test.each<[string, Partial<BillingOrder>, OrderStatus]>([
    ["paid", {}, "paid"],
    ["not paid yet", { paid: false, status: "pending", invoiceNumber: null }, "pending"],
    ["refunded in full", { refundedAmount: 20_000, status: "refunded" }, "refunded"],
    ["refunded in part", { refundedAmount: 5_000, status: "partially_refunded" }, "partiallyRefunded"],
    // The amounts decide, so a status word Polar adds later cannot hide a refund.
    ["refund in the amounts, unknown word", { refundedAmount: 5_000, status: "adjusted" }, "partiallyRefunded"],
    ["refunded word with a full refund amount", { refundedAmount: 20_000, status: "paid" }, "refunded"],
    ["a free order is paid, not refunded", { totalAmount: 0, refundedAmount: 0 }, "paid"],
  ])("%s", (_name, over, status) => {
    expect(orderStatus(order(over))).toBe(status);
  });
});

describe("showsPayments", () => {
  const billing = (sub: WorkspaceBilling["subscription"], configured = true): WorkspaceBilling => ({
    configured,
    subscription: sub,
    trial: null,
  });
  test.each<[string, WorkspaceBilling | undefined, boolean, boolean]>([
    ["paying through Polar, may read", billing(subscription()), true, true],
    ["a cancelled Polar plan keeps its history", billing(subscription({ status: "cancelled" })), true, true],
    ["paying through Polar, may not read", billing(subscription()), false, false],
    ["arranged by our team", billing(subscription({ provider: null })), true, false],
    ["nothing paid", billing(null), true, false],
    ["payments off on this deployment", billing(subscription(), false), true, false],
    ["no answer yet", undefined, true, false],
  ])("%s", (_name, b, canRead, shown) => {
    expect(showsPayments(b, canRead)).toBe(shown);
  });
});

describe("freshInvoice", () => {
  const order = (over: Partial<BillingOrder>): BillingOrder => ({
    id: "ord_new",
    createdAt: new Date(NOW - 5 * 60_000),
    description: "Business (monthly)",
    totalAmount: 20_000,
    refundedAmount: 0,
    currency: "usd",
    status: "paid",
    paid: true,
    invoiceNumber: "WK-0002",
    ...over,
  });
  test("the newest order, paid minutes ago, is ready", () => {
    const newest = order({});
    expect(freshInvoice([newest, order({ id: "ord_old", createdAt: new Date("2026-11-14T00:00:00Z") })], NOW)).toEqual({
      kind: "ready",
      order: newest,
    });
  });
  test.each<[string, BillingOrder[] | undefined]>([
    ["no answer yet", undefined],
    ["Polar lists no order yet", []],
    ["the newest is not paid yet", [order({ paid: false, status: "pending", invoiceNumber: null })]],
    // The order just paid is not listed yet: an older payment's invoice is not the one to offer.
    ["only an earlier payment", [order({ createdAt: new Date(NOW - FRESH_ORDER_MS - 1) })]],
  ])("%s: soon", (_name, orders) => {
    expect(freshInvoice(orders, NOW)).toEqual({ kind: "soon" });
  });
});

describe("invoicePdfUrl", () => {
  test("the api's same-origin PDF route, with the ids encoded", () => {
    expect(invoicePdfUrl("ws_1", "ord/1")).toBe("/v1/workspaces/ws_1/billing/orders/ord%2F1/invoice.pdf");
  });
});

describe("shownDemo", () => {
  const trial = { planKey: "business", endsAt: new Date(NOW + 36 * 3_600_000) };
  const billing = (sub: WorkspaceBilling["subscription"], t: WorkspaceBilling["trial"]): WorkspaceBilling => ({
    configured: true,
    subscription: sub,
    trial: t,
  });
  test.each<[string, WorkspaceBilling | undefined, WorkspaceBilling["trial"]]>([
    ["a running demo, nothing paid", billing(null, trial), trial],
    ["no demo", billing(null, null), null],
    ["a paid plan wins over the demo", billing(subscription(), trial), null],
    ["a plan arranged by our team wins too", billing(subscription({ provider: null }), trial), null],
    [
      "a plan cancelled in the portal but still paid for wins",
      billing(subscription({ cancelAtPeriodEnd: true }), trial),
      null,
    ],
    ["an ended plan gives way to a running demo", billing(subscription({ status: "cancelled" }), trial), trial],
    ["a demo whose end has passed is not shown", billing(null, { ...trial, endsAt: new Date(NOW - 1) }), null],
    ["no answer yet", undefined, null],
  ])("%s", (_name, b, shown) => {
    expect(shownDemo(b, NOW)).toEqual(shown);
  });
});

describe("demoLeft", () => {
  const at = (hours: number) => new Date(NOW + hours * 3_600_000);
  test.each([
    [47.9, { unit: "days", count: 1 }],
    [48, { unit: "days", count: 2 }],
    [23.9, { unit: "hours", count: 23 }],
    [1, { unit: "hours", count: 1 }],
    [0.5, { unit: "soon" }],
  ] as const)("%s hours left reads %o", (hours, left) => {
    expect(demoLeft(at(hours), NOW)).toEqual(left);
  });
});
