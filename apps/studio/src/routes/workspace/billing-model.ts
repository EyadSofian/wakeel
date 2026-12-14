import type { BillingOrder, PlanInterval, PlanPrices, PublicPlan, WorkspaceBilling } from "@wakeel/contracts/browser";

/**
 * The decisions behind Settings → Billing (ADR-106), kept apart from the screen so they are tested
 * without a browser. Nothing here grants anything: what the workspace pays for is whatever
 * `GET …/billing` says, and the screen only reads it.
 */

/** What one plan costs for the chosen billing period, as the plan card shows it. */
export type PriceView =
  | {
      kind: "price";
      amountCents: number;
      currency: string;
      per: "month" | "year";
      /** Yearly only: the year's price spread over twelve months. */
      perMonthCents: number | null;
      /** Yearly only: how much less than twelve monthly payments, in whole percent; null when none. */
      savingPercent: number | null;
    }
  /** The plan is a quote: no price on screen, a contact link instead. */
  | { kind: "contact" }
  /** Yearly was chosen and the plan has no yearly price. */
  | { kind: "monthly-only" };

export function priceView(prices: PlanPrices, interval: PlanInterval): PriceView {
  const monthly = prices.monthly;
  if (monthly.contactSales || monthly.amountCents === null) return { kind: "contact" };
  if (interval === "monthly") {
    return {
      kind: "price",
      amountCents: monthly.amountCents,
      currency: prices.currency,
      per: "month",
      perMonthCents: null,
      savingPercent: null,
    };
  }
  const annual = prices.annual;
  if (annual === null) return { kind: "monthly-only" };
  if (annual.contactSales || annual.amountCents === null) return { kind: "contact" };
  const fullYear = monthly.amountCents * 12;
  const saving = fullYear > 0 ? Math.round(((fullYear - annual.amountCents) / fullYear) * 100) : 0;
  return {
    kind: "price",
    amountCents: annual.amountCents,
    currency: prices.currency,
    per: "year",
    perMonthCents: Math.round(annual.amountCents / 12),
    savingPercent: saving > 0 ? saving : null,
  };
}

/**
 * An amount in minor units as money, whole when it is whole. Written the same way in every language
 * ("$200"), as the public site and Polar's checkout write it, so the figure a buyer compares is the
 * figure they are charged.
 */
export function formatMoney(amountCents: number, currency: string): string {
  const whole = amountCents % 100 === 0;
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: whole ? 0 : 2,
  }).format(amountCents / 100);
}

/**
 * Whether the plans can be bought from here. A Polar subscription is changed in Polar's portal: the
 * api refuses a second checkout so nobody is charged twice (`billing_subscription_active`). A
 * subscription an administrator set (provider null) can be replaced by paying.
 */
export function canCheckout(billing: WorkspaceBilling | undefined): boolean {
  return billing !== undefined && billing.subscription?.provider !== "polar";
}

/** How long the screen waits for Polar's webhook after the buyer comes back, before saying so. */
export const CHECKOUT_WAIT_MS = 60_000;
/** How often it asks the api again while it waits. */
export const CHECKOUT_POLL_MS = 3_000;

/**
 * Where a buyer back from Polar stands. The redirect proves nothing; only the api's answer does:
 * `done` once the subscription is Polar's, `late` when a minute passed without it.
 */
export type CheckoutPhase = "none" | "waiting" | "done" | "late";

export function checkoutPhase(
  billing: WorkspaceBilling | undefined,
  returned: boolean,
  startedAt: number,
  now: number,
): CheckoutPhase {
  if (!returned) return "none";
  if (billing?.subscription?.provider === "polar") return "done";
  if (now - startedAt >= CHECKOUT_WAIT_MS) return "late";
  return "waiting";
}

/** The billing query's refetch interval for a phase: polling only while waiting. */
export const checkoutPollInterval = (phase: CheckoutPhase): number | false =>
  phase === "waiting" ? CHECKOUT_POLL_MS : false;

/**
 * Whether buying is paused: back from Polar and the api has not shown the payment yet. A second
 * checkout then could charge the buyer twice, so the plans wait until the page is reloaded.
 */
export const buyingPaused = (phase: CheckoutPhase): boolean => phase === "waiting" || phase === "late";

/** Which line under the current plan says when it renews or stops. */
export type PeriodLine = "renews" | "ends" | "ended" | "runsUntil";

export function periodLine(subscription: NonNullable<WorkspaceBilling["subscription"]>): PeriodLine {
  if (subscription.status === "cancelled") return "ended";
  if (subscription.provider === null) return "runsUntil";
  return subscription.cancelAtPeriodEnd ? "ends" : "renews";
}

/** A plan's name in the session's language, or its key made readable when it is not on sale. */
export function planName(key: string, plans: readonly PublicPlan[] | undefined, locale: string): string {
  const plan = plans?.find((p) => p.key === key);
  if (plan === undefined) return `${key.charAt(0).toUpperCase()}${key.slice(1).replaceAll("_", " ")}`;
  return locale === "ar" && plan.nameAr ? plan.nameAr : plan.name;
}

/** How one payment reads in the Payments table. */
export type OrderStatus = "paid" | "refunded" | "partiallyRefunded" | "pending";

/**
 * A Polar order's state, from its amounts first and its status word second: a refund shows even if
 * Polar names a new status, and an order not yet paid never offers an invoice.
 */
export function orderStatus(order: BillingOrder): OrderStatus {
  if (order.refundedAmount > 0 && order.refundedAmount >= order.totalAmount) return "refunded";
  if (order.refundedAmount > 0) return "partiallyRefunded";
  if (order.status === "refunded") return "refunded";
  if (order.status === "partially_refunded") return "partiallyRefunded";
  return order.paid ? "paid" : "pending";
}

/**
 * Whether Settings → Billing lists payments: only a workspace that pays (or paid) through Polar has
 * any, and only an owner or admin (`workspace.update`) may read them; the api enforces both.
 */
export function showsPayments(billing: WorkspaceBilling | undefined, canRead: boolean): boolean {
  return canRead && billing?.configured === true && billing.subscription?.provider === "polar";
}
