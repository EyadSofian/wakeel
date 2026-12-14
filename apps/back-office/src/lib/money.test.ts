import { describe, expect, test } from "vitest";
import { formatMoney, invoiceHref, orderStatus } from "./money";

const order = (o: Partial<{ totalAmount: number; refundedAmount: number; status: string; paid: boolean }>) => ({
  totalAmount: 4000,
  refundedAmount: 0,
  status: "paid",
  paid: true,
  ...o,
});

describe("payments in the Back Office", () => {
  test("amounts are whole when they are whole, and in dollars in every language", () => {
    expect(formatMoney(40_000, "usd")).toBe("$400");
    expect(formatMoney(1_999, "USD")).toBe("$19.99");
  });

  test.each([
    ["paid", order({}), "paid"],
    ["not yet paid", order({ paid: false, status: "pending" }), "pending"],
    ["fully refunded, whatever the status word", order({ refundedAmount: 4000, status: "paid" }), "refunded"],
    ["partly refunded", order({ refundedAmount: 1000 }), "partiallyRefunded"],
    ["refunded by status alone", order({ status: "refunded" }), "refunded"],
    ["partly refunded by status alone", order({ status: "partially_refunded" }), "partiallyRefunded"],
  ] as const)("%s", (_, o, expected) => {
    expect(orderStatus(o)).toBe(expected);
  });

  test("the invoice is a same-origin address, with its ids escaped", () => {
    expect(invoiceHref("ws_1", "ord/1")).toBe("/v1/admin/workspaces/ws_1/billing/orders/ord%2F1/invoice.pdf");
  });
});
