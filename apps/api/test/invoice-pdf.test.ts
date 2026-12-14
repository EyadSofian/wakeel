import { describe, expect, test } from "vitest";
import { type InvoiceData, renderInvoicePdf, sellerLines } from "../src/billing/invoice-pdf";

/** Wakeelk's invoice PDF (ADR-106 amendment 10): it renders, in Latin and Arabic, from Polar's figures. */

const base: InvoiceData = {
  number: "WAK-0001",
  issuedAt: new Date("2026-12-14T10:00:00Z"),
  paid: true,
  currency: "usd",
  billTo: { name: "Taha Aref", email: "buyer@example.test", address: null },
  lines: [{ label: "Wakeelk Starter, monthly", amount: 20000, periodStart: null, periodEnd: null }],
  subtotal: 20000,
  discount: 0,
  tax: 0,
  total: 20000,
  refunded: 0,
};

describe("renderInvoicePdf", () => {
  test("produces a one-page PDF titled with the invoice number", async () => {
    const pdf = await renderInvoicePdf(base);
    const text = pdf.toString("latin1");
    expect(text.startsWith("%PDF-")).toBe(true);
    expect(text).toContain("(Invoice WAK-0001)");
    expect(text.match(/\/Type \/Page\b/g)).toHaveLength(1);
  });

  test("an Arabic name, a discount, tax and a refund all render", async () => {
    const pdf = await renderInvoicePdf({
      ...base,
      billTo: {
        name: "طه عارف",
        email: null,
        address: { line1: "شارع اليرموك", line2: null, postalCode: null, city: "الرياض", state: null, country: "SA" },
      },
      discount: 19900,
      tax: 15,
      total: 115,
      refunded: 115,
    });
    expect(pdf.length).toBeGreaterThan(5_000);
  });

  test("the seller block names no person, only Wakeelk's country and contacts", () => {
    expect(sellerLines()).toEqual(["Egypt", "contact@wakeelk.org", "wakeelk.org"]);
    expect(sellerLines().join(" ")).not.toMatch(/operated by|farag/i);
  });
});
