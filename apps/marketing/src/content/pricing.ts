import type { Billing, FixedPrice } from "./commercial";

/** Whole-dollar arithmetic for a fixed price. Every displayed amount comes from here. */
export interface PriceView {
  /** Per-month amount shown large. */
  perMonth: number;
  /** Charged once a year (annual billing only). */
  chargedYearly: number | null;
  /** Saving against twelve monthly payments (annual billing only). */
  savingYearly: number | null;
  discountPercent: number;
}

export function priceView(price: FixedPrice, billing: Billing): PriceView {
  const discountPercent = Math.round(price.annualDiscount * 100);
  if (billing === "monthly") {
    return { perMonth: price.monthly, chargedYearly: null, savingYearly: null, discountPercent };
  }
  const fullYear = price.monthly * 12;
  // Work in cents so 5% of an amount never picks up floating-point dust.
  const chargedCents = Math.round(fullYear * 100 * (1 - price.annualDiscount));
  const chargedYearly = chargedCents / 100;
  return {
    perMonth: chargedCents / 100 / 12,
    chargedYearly,
    savingYearly: fullYear - chargedYearly,
    discountPercent,
  };
}

export function formatUsd(amount: number): string {
  const whole = Number.isInteger(amount);
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: whole ? 0 : 2,
  }).format(amount);
}
