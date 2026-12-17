import { CURRENCIES, type Currency, MAX_VALUE_MINOR, MINOR_DIGITS } from "@wakeel/contracts";

/** Amounts are integer minor units; the rules here keep them honest (ADR-115 §2). */

export const isCurrency = (value: string): value is Currency => (CURRENCIES as readonly string[]).includes(value);

export type MoneyIssue = "value_negative" | "value_too_large" | "currency_invalid";

export function moneyIssue(value: { amountMinor: number; currency: string } | null | undefined): MoneyIssue | null {
  if (value === null || value === undefined) return null;
  if (!Number.isSafeInteger(value.amountMinor) || value.amountMinor < 0) return "value_negative";
  if (value.amountMinor > MAX_VALUE_MINOR) return "value_too_large";
  if (!isCurrency(value.currency.toUpperCase())) return "currency_invalid";
  return null;
}

/**
 * One line's total: quantity × unit price × (1 − discount), rounded half away from zero to a whole
 * minor unit, as Avenor does. Computed with scaled integers where it can, so 0.1 + 0.2 style float
 * noise never moves a price by a unit.
 */
export function lineTotal(quantity: number, unitPriceMinor: number, discountPercent: number): number {
  // quantity has at most two decimals and the discount at most two: work in hundredths of each.
  const q = Math.round(quantity * 100);
  const d = Math.round((100 - discountPercent) * 100);
  const exact = (q * unitPriceMinor * d) / 1_000_000;
  const rounded = Math.round(Math.abs(exact) + Number.EPSILON * Math.abs(exact));
  return exact < 0 ? -rounded : rounded;
}

/** A minor-unit amount as a decimal string in major units, with the currency's own digits (KWD has three). */
export function formatMinor(amountMinor: number, currency: Currency): string {
  const digits = MINOR_DIGITS[currency];
  const sign = amountMinor < 0 ? "-" : "";
  const abs = Math.abs(amountMinor);
  const scale = 10 ** digits;
  const major = Math.floor(abs / scale);
  const minor = String(abs % scale).padStart(digits, "0");
  return `${sign}${major}${digits > 0 ? `.${minor}` : ""}`;
}

/** The inverse, for forms: "1250.50" in USD is 125050. Returns null for anything that is not a plain amount. */
export function parseMajor(text: string, currency: Currency): number | null {
  const digits = MINOR_DIGITS[currency];
  const clean = text.trim().replace(/[,\s]/g, "");
  const m = new RegExp(`^(\\d{1,12})(?:\\.(\\d{1,${digits}}))?$`).exec(clean);
  if (!m) return null;
  const minor = (m[2] ?? "").padEnd(digits, "0");
  return Number(m[1]) * 10 ** digits + (minor === "" ? 0 : Number(minor));
}
