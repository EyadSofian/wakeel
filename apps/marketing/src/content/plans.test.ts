import { describe, expect, it } from "vitest";
import { claims } from "./claims";
import { FALLBACK_PLANS } from "./live-plans";
import { planViews } from "./plan-view";
import { addOns, catalog } from "./plans";
import { livePriceView } from "./pricing";

describe("plan catalog", () => {
  // ADR-098 §3: prices are the catalogue's. The seeded fallback the page pre-renders is the owner's.
  it("pre-renders the owner's three prices, and 5% off yearly", () => {
    const views = planViews(FALLBACK_PLANS);
    expect(views.map((p) => [p.id, livePriceView(p.price, "monthly")?.perMonth])).toEqual([
      ["starter", 200],
      ["business", 400],
      ["agency", 600],
    ]);
    expect(views.map((p) => livePriceView(p.price, "annual")?.chargedYearly)).toEqual([2280, 4560, 6840]);
    expect(views.map((p) => livePriceView(p.price, "annual")?.discountPercent)).toEqual([5, 5, 5]);
  });

  it("names only real, shipped capabilities as available", () => {
    for (const plan of catalog) {
      for (const f of plan.features) {
        if (!f.claim) continue;
        const claim = claims.find((c) => c.id === f.claim);
        expect(claim, `${plan.id}: ${f.claim}`).toBeDefined();
        // A feature built on a planned claim can never be shown as included.
        if (claim?.status !== "preview") expect(f.status, `${plan.id}: ${f.claim}`).toBe("planned");
      }
    }
  });

  it("marks the agency features that are not built yet as planned", () => {
    const agency = catalog.find((p) => p.id === "agency");
    const planned = agency?.features.filter((f) => f.status === "planned").map((f) => f.text.en) ?? [];
    for (const name of ["Agency dashboard", "Branded client portal", "Custom domain", "Client service plans"]) {
      expect(
        planned.some((p) => p.startsWith(name)),
        name,
      ).toBe(true);
    }
  });

  it("never sells unlimited usage: only the agent count may have no limit", () => {
    for (const plan of planViews(FALLBACK_PLANS)) {
      for (const a of plan.allowances) {
        if (a.value === null) expect(a.label.en).toBe("AI agents");
      }
    }
    expect(JSON.stringify(catalog).toLowerCase()).not.toContain("unlimited");
  });

  it("never offers to resell the platform", () => {
    const text = JSON.stringify(catalog).toLowerCase();
    for (const word of ["resell", "sublicense", "white-label reseller", "own the platform"]) {
      expect(text).not.toContain(word);
    }
  });

  it("gives every plan and add-on an Arabic text", () => {
    for (const plan of catalog) {
      expect(plan.name.ar).not.toBe("");
      for (const f of plan.features) expect(f.text.ar, f.text.en).not.toBe("");
    }
    for (const a of addOns) expect(a.name.ar).not.toBe("");
  });
});

/*
 * ADR-098 §3: the sheet and the comparison read prices live, but a few sentences (the pricing FAQ,
 * the pricing page's description for search engines) quote them as words, pre-rendered. They quote
 * the seeded catalogue, and this test keeps them equal to it, so a change to the seed cannot leave
 * stale prose behind. A price published later in the Back Office updates the sheet at once; those
 * sentences change with the next edit to the seed and the site.
 */
describe("prices quoted in prose", () => {
  it("match the seeded catalogue", async () => {
    const files = await Promise.all([import("./faq"), import("./pages"), import("./ar/misc")]);
    const prose = JSON.stringify(files);
    const usd = new Intl.NumberFormat("en-US");
    for (const plan of FALLBACK_PLANS) {
      const monthly = (plan.prices.monthly.amountCents ?? 0) / 100;
      const annual = (plan.prices.annual?.amountCents ?? 0) / 100;
      expect(prose, `${plan.key} monthly`).toContain(`$${usd.format(monthly)}`);
      expect(prose, `${plan.key} annual`).toContain(usd.format(annual));
    }
  });
});
