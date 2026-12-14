import type { BillingOrder } from "@wakeel/contracts/browser";

/*
 * Money and payment states for the Back Office's Payments card (ADR-106 amendment 10).
 *
 * The same rules as the Studio's billing page (apps/studio/src/routes/workspace/billing-model.ts).
 * Apps never import from each other (CLAUDE.md §4), so the two short functions live here too, and
 * both are tested against the same cases.
 */

/** An amount in minor units, whole when it is whole, written as Polar's receipt writes it ("$200"). */
export function formatMoney(amountCents: number, currency: string): string {
  const whole = amountCents % 100 === 0;
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: currency.toUpperCase(),
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: whole ? 0 : 2,
  }).format(amountCents / 100);
}

export type OrderStatus = "paid" | "refunded" | "partiallyRefunded" | "pending";

/**
 * A Polar order's state from its amounts first and its status word second: a refund shows even if
 * Polar names a new status, and an order not yet paid never offers an invoice.
 */
export function orderStatus(order: Pick<BillingOrder, "refundedAmount" | "totalAmount" | "status" | "paid">) {
  if (order.refundedAmount > 0 && order.refundedAmount >= order.totalAmount) return "refunded" as const;
  if (order.refundedAmount > 0) return "partiallyRefunded" as const;
  if (order.status === "refunded") return "refunded" as const;
  if (order.status === "partially_refunded") return "partiallyRefunded" as const;
  return order.paid ? ("paid" as const) : ("pending" as const);
}

/** The same-origin address of Wakeelk's own invoice for one order (the Back Office is under /admin). */
export const invoiceHref = (workspaceId: string, orderId: string): string =>
  `/v1/admin/workspaces/${encodeURIComponent(workspaceId)}/billing/orders/${encodeURIComponent(orderId)}/invoice.pdf`;
