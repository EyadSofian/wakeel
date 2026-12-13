import type { AdminPlan } from "@wakeel/contracts/browser";
import { describe, expect, test } from "vitest";
import { annualSaving, centsOf, changesBetween, fieldErrors, formOf, majorOf, toDraftBody } from "./model";

const GB = 1024 ** 3;

const plan = (over: Partial<AdminPlan> = {}): AdminPlan => ({
  id: "pln_01m9jhrgda85jdpatsg9p9xf43",
  key: "starter",
  version: 1,
  status: "published",
  revision: 1,
  name: "Starter",
  nameAr: "البداية",
  description: "For a first agent.",
  descriptionAr: null,
  limits: { agents: 5, workspaces: 1, members: 5, turnsPerMonth: 10_000, storageBytes: 2 * GB },
  capabilities: { agency: false, templates: false, evaluations: false, whiteLabel: false, modelTier: "standard" },
  isPublic: true,
  sortOrder: 10,
  prices: {
    currency: "USD",
    monthly: { amountCents: 20_000, contactSales: false },
    annual: { amountCents: 228_000, contactSales: false },
  },
  publishedAt: new Date("2026-12-11T00:00:00Z"),
  publishedBy: null,
  retiredAt: null,
  retiredBy: null,
  retiredReason: null,
  createdBy: null,
  createdAt: new Date("2026-12-11T00:00:00Z"),
  updatedAt: new Date("2026-12-11T00:00:00Z"),
  ...over,
});

describe("money", () => {
  test.each([
    ["200", 20_000],
    ["199.99", 19_999],
    ["0", 0],
    ["0.5", 50],
  ])("%s is %i cents", (text, cents) => {
    expect(centsOf(text)).toBe(cents);
  });

  test.each(["", "-1", "1.999", "abc", "1,000", "12345678"])("%s is not an amount", (text) => {
    expect(centsOf(text)).toBeNaN();
  });

  test("major units drop .00 and keep real cents", () => {
    expect(majorOf(20_000)).toBe("200");
    expect(majorOf(19_999)).toBe("199.99");
    expect(majorOf(null)).toBe("");
  });

  test("the annual saving is against twelve monthly payments", () => {
    const p = plan().prices;
    expect(annualSaving(p?.monthly ?? { amountCents: 0, contactSales: false }, p?.annual ?? null)).toBe(5);
    expect(annualSaving({ amountCents: null, contactSales: true }, null)).toBeNull();
  });
});

describe("form round trip", () => {
  test("a stored plan comes back unchanged through the form", () => {
    const body = toDraftBody(formOf(plan()));
    expect(body.success).toBe(true);
    if (!body.success) return;
    const stored = plan();
    expect(body.data).toEqual({
      name: stored.name,
      nameAr: stored.nameAr,
      description: stored.description,
      descriptionAr: null,
      limits: stored.limits,
      capabilities: stored.capabilities,
      isPublic: true,
      sortOrder: 10,
      prices: stored.prices,
    });
  });

  test("uncapped agents are stored as null, and optional limits only when filled", () => {
    const form = formOf(plan());
    form.agentsUncapped = true;
    form.limits.customDomains = "2";
    const body = toDraftBody(form);
    expect(body.success && body.data.limits).toEqual({ ...plan().limits, agents: null, customDomains: 2 });
  });

  test("contact sales sends no amount, and no annual price when annual is not offered", () => {
    const form = formOf(plan());
    form.monthly = { amount: "999", contactSales: true };
    form.annualOffered = false;
    const body = toDraftBody(form);
    expect(body.success && body.data.prices).toEqual({
      currency: "USD",
      monthly: { amountCents: null, contactSales: true },
      annual: null,
    });
  });

  test("bad input fails on the field it came from", () => {
    const form = formOf(plan());
    form.name = " ";
    form.limits.members = "five";
    form.monthly.amount = "1.234";
    const body = toDraftBody(form);
    expect(body.success).toBe(false);
    if (body.success) return;
    expect(Object.keys(fieldErrors(body.error.issues)).sort()).toEqual([
      "limits.members",
      "name",
      "prices.monthly.amountCents",
    ]);
  });

  test("Arabic text survives the form as written", () => {
    const form = formOf(plan({ descriptionAr: "لأول وكيل في الإنتاج — Starter" }));
    const body = toDraftBody(form);
    expect(body.success && body.data.descriptionAr).toBe("لأول وكيل في الإنتاج — Starter");
  });
});

describe("what publishing changes", () => {
  test("lists only the fields that differ", () => {
    const current = plan();
    const draft = plan({
      status: "draft",
      version: 2,
      prices: { ...plan().prices!, monthly: { amountCents: 25_000, contactSales: false } },
      limits: { ...plan().limits, members: 8 },
    });
    expect(changesBetween(current, draft).map((c) => c.field)).toEqual(["prices.monthly", "limits.members"]);
  });

  test("a first publish has nothing to compare with", () => {
    expect(changesBetween(null, plan({ status: "draft" }))).toEqual([]);
  });
});
