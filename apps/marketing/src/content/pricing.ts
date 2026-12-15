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
  return formatMoney(amount, "USD");
}

/**
 * A catalogue price for a billing choice (ADR-098 §3), in major units. `null` when the plan is a
 * custom quote. Annual figures come from the catalogue's own annual price, not from a discount the
 * site assumes; a plan without an annual price shows its monthly price under either choice.
 */
export function livePriceView(
  price: { monthly: { amountCents: number | null }; annual: { amountCents: number | null } | null },
  billing: Billing,
): PriceView | null {
  const monthlyCents = price.monthly.amountCents;
  if (monthlyCents === null) return null;
  const monthly = monthlyCents / 100;
  const annualCents = price.annual?.amountCents ?? null;
  const fullYear = monthlyCents * 12;
  const discountPercent =
    annualCents === null || fullYear === 0 ? 0 : Math.round(((fullYear - annualCents) / fullYear) * 100);
  if (billing === "monthly" || annualCents === null) {
    return { perMonth: monthly, chargedYearly: null, savingYearly: null, discountPercent };
  }
  return {
    perMonth: annualCents / 100 / 12,
    chargedYearly: annualCents / 100,
    savingYearly: (fullYear - annualCents) / 100,
    discountPercent,
  };
}

/** An amount in a plan's currency, whole when it is whole. */
export function formatMoney(amount: number, currency: string): string {
  const whole = Number.isInteger(amount);
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: whole ? 0 : 2,
  }).format(amount);
}
