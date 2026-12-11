import { describe, expect, it } from "vitest";
import { claims } from "./claims";
import { addOns, catalog } from "./plans";
import { priceView } from "./pricing";

describe("plan catalog", () => {
  it("has the owner's three prices, and 5% off yearly", () => {
    expect(catalog.map((p) => [p.id, p.price.monthly])).toEqual([
      ["starter", 200],
      ["business", 400],
      ["agency", 600],
    ]);
    expect(catalog.map((p) => priceView(p.price, "annual").chargedYearly)).toEqual([2280, 4560, 6840]);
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
    for (const plan of catalog) {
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
