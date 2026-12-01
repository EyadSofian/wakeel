import { describe, expect, it } from "vitest";
import { claims } from "./claims";
import { plans } from "./commercial";
import { formatUsd, priceView } from "./pricing";

const standard = plans.find((p) => p.id === "standard");
if (standard?.price.kind !== "fixed") throw new Error("Standard must have a fixed price");
const price = standard.price;

describe("pricing", () => {
  it("shows the owner-confirmed monthly price", () => {
    expect(priceView(price, "monthly")).toEqual({
      perMonth: 600,
      chargedYearly: null,
      savingYearly: null,
      discountPercent: 5,
    });
  });

  it("charges $6,840 once a year, $570 a month equivalent, saving $360", () => {
    const v = priceView(price, "annual");
    expect(v.chargedYearly).toBe(6840);
    expect(v.perMonth).toBe(570);
    expect(v.savingYearly).toBe(360);
    expect(v.discountPercent).toBe(5);
  });

  it("formats whole dollars without cents", () => {
    expect(formatUsd(6840)).toBe("$6,840");
    expect(formatUsd(570)).toBe("$570");
    expect(formatUsd(12.5)).toBe("$12.50");
  });

  it("keeps Enterprise as a quote: no unapproved price is published", () => {
    const enterprise = plans.find((p) => p.id === "enterprise");
    expect(enterprise?.price.kind).toBe("quote");
  });

  it("lists only capabilities that exist in the claims registry and are in preview", () => {
    for (const plan of plans) {
      for (const id of plan.capabilities) {
        const claim = claims.find((c) => c.id === id);
        expect(claim, `${plan.id}: ${id}`).toBeDefined();
        expect(claim?.status, `${plan.id}: ${id}`).toBe("preview");
      }
    }
  });

  it("never promises unlimited usage", () => {
    const text = JSON.stringify(plans).toLowerCase();
    expect(text).not.toContain("unlimited");
    expect(text).not.toContain("uptime");
  });
});
