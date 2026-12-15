import { FALLBACK_PUBLIC_PLANS, PublicPlansResponse } from "@wakeel/contracts";
import { describe, expect, it } from "vitest";
import { FALLBACK_PLANS, type LivePlan, parsePlans } from "./live-plans";
import { planViews } from "./plan-view";
import { livePriceView } from "./pricing";

/**
 * ADR-098 §3. The site checks `GET /v1/plans` by hand to keep zod out of its bundle; these tests
 * prove the hand check accepts exactly what the contracts' schema accepts, on every fixture.
 */

const base = FALLBACK_PLANS[0] as LivePlan;
const variants: [string, unknown][] = [
  ["the seeded catalogue", { plans: FALLBACK_PLANS }],
  ["the contracts' fallback", { plans: FALLBACK_PUBLIC_PLANS }],
  ["no plans", { plans: [] }],
  [
    "contact sales",
    {
      plans: [
        { ...base, prices: { currency: "USD", monthly: { amountCents: null, contactSales: true }, annual: null } },
      ],
    },
  ],
  ["optional limits", { plans: [{ ...base, limits: { ...base.limits, customDomains: 2 } }] }],
  ["Arabic names", { plans: [{ ...base, nameAr: "البداية", descriptionAr: "وصف" }] }],
  ["not an object", "nope"],
  ["no plans field", {}],
  [
    "an amount with contact sales",
    { plans: [{ ...base, prices: { ...base.prices, monthly: { amountCents: 5, contactSales: true } } }] },
  ],
  [
    "neither amount nor contact sales",
    { plans: [{ ...base, prices: { ...base.prices, monthly: { amountCents: null, contactSales: false } } }] },
  ],
  ["a negative limit", { plans: [{ ...base, limits: { ...base.limits, members: -1 } }] }],
  [
    "a fractional amount",
    { plans: [{ ...base, prices: { ...base.prices, monthly: { amountCents: 1.5, contactSales: false } } }] },
  ],
  ["a bad key", { plans: [{ ...base, key: "Starter" }] }],
  ["a lower-case currency", { plans: [{ ...base, prices: { ...base.prices, currency: "usd" } }] }],
  ["a missing limit", { plans: [{ ...base, limits: { agents: 1, workspaces: 1, members: 1, turnsPerMonth: 1 } }] }],
  ["a missing name", { plans: [{ ...base, name: undefined }] }],
  ["no capabilities", { plans: [{ ...base, capabilities: undefined }] }],
  ["an unknown model tier", { plans: [{ ...base, capabilities: { ...base.capabilities, modelTier: "ultra" } }] }],
];

describe("the response check agrees with the contract", () => {
  it.each(variants)("%s", (_name, body) => {
    expect(parsePlans(body) !== null).toBe(PublicPlansResponse.safeParse(body).success);
  });
});

describe("merging the catalogue's numbers with the site's words", () => {
  const live = (over: Partial<LivePlan>): LivePlan => ({ ...base, ...over });

  it("follows the catalogue's order and set of plans", () => {
    const agency = FALLBACK_PLANS[2] as LivePlan;
    expect(planViews([agency, base]).map((p) => p.id)).toEqual(["agency", "starter"]);
  });

  it("shows a published plan the site has no words for, with its catalogue name and allowances", () => {
    const [view] = planViews([
      live({ key: "nonprofit", name: "Nonprofit", nameAr: "غير ربحي", description: "For charities." }),
    ]);
    expect(view).toMatchObject({
      id: "nonprofit",
      known: false,
      features: [],
      name: { en: "Nonprofit", ar: "غير ربحي" },
    });
    expect(view?.allowances.map((a) => a.label.en)).toEqual([
      "AI agents",
      "Workspaces",
      "Team members",
      "AI turns a month",
      "Storage",
    ]);
  });

  it("takes allowance numbers from the catalogue, storage in GB", () => {
    const [view] = planViews([live({ limits: { ...base.limits, agents: 9, storageBytes: 5 * 1024 ** 3 } })]);
    const by = Object.fromEntries((view?.allowances ?? []).map((a) => [a.label.en, a.value]));
    expect(by).toMatchObject({ "AI agents": 9, Storage: 5 });
  });

  it("reads a new price straight from the catalogue, annual saving included", () => {
    const [view] = planViews([
      live({
        prices: {
          currency: "USD",
          monthly: { amountCents: 25_000, contactSales: false },
          annual: { amountCents: 270_000, contactSales: false },
        },
      }),
    ]);
    const v = view ? livePriceView(view.price, "annual") : null;
    expect(v).toEqual({ perMonth: 225, chargedYearly: 2700, savingYearly: 300, discountPercent: 10 });
  });

  it("shows a plan without an annual price at its monthly price under either choice", () => {
    const [view] = planViews([live({ prices: { ...base.prices, annual: null } })]);
    expect(view ? livePriceView(view.price, "annual")?.chargedYearly : undefined).toBeNull();
  });
});
