import { describe, expect, test } from "vitest";
import { type PolarOrder, polarHttpClient } from "../src/billing/polar";

/** Polar's invoice is the only invoice (Polar terms §10.1, ADR-106 amendment 11): how the client asks for it. */

const order: PolarOrder = {
  id: "ord_1",
  createdAt: "2026-12-14T10:00:00Z",
  description: "Wakeelk Starter, monthly",
  totalAmount: 20000,
  refundedAmount: 0,
  currency: "usd",
  status: "paid",
  paid: true,
  invoiceNumber: null,
  isInvoiceGenerated: false,
  customerId: "cus_1",
  customerExternalId: "ws_1",
};

const client = (answers: Record<string, () => Response>, calls: string[]) =>
  polarHttpClient({
    environment: "sandbox",
    accessToken: "test-token",
    fetch: async (url, init) => {
      const key = `${init?.method} ${new URL(String(url)).pathname}`;
      calls.push(key);
      const answer = answers[key];
      if (answer === undefined) throw new Error(`unexpected ${key}`);
      return answer();
    },
  });

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("invoiceUrl", () => {
  test("asks Polar to generate the invoice, then returns its address", async () => {
    const calls: string[] = [];
    const polar = client(
      {
        "POST /v1/orders/ord_1/invoice": () => new Response(null, { status: 202 }),
        "GET /v1/orders/ord_1/invoice": () => json(200, { url: "https://polar.sh/invoices/1.pdf" }),
      },
      calls,
    );
    await expect(polar.invoiceUrl(order)).resolves.toBe("https://polar.sh/invoices/1.pdf");
    expect(calls).toEqual(["POST /v1/orders/ord_1/invoice", "GET /v1/orders/ord_1/invoice"]);
  });

  test("an order without a billing name or address says so, with the fix", async () => {
    const polar = client({ "POST /v1/orders/ord_1/invoice": () => json(422, { detail: [] }) }, []);
    await expect(polar.invoiceUrl(order)).rejects.toMatchObject({ code: "billing_invoice_needs_address" });
  });

  test("an invoice already made is fetched without asking again", async () => {
    const calls: string[] = [];
    const polar = client(
      { "GET /v1/orders/ord_1/invoice": () => json(200, { url: "https://polar.sh/invoices/1.pdf" }) },
      calls,
    );
    await expect(polar.invoiceUrl({ ...order, isInvoiceGenerated: true })).resolves.toBe(
      "https://polar.sh/invoices/1.pdf",
    );
    expect(calls).toEqual(["GET /v1/orders/ord_1/invoice"]);
  });

  test("while Polar is still making it, there is no address yet", async () => {
    const polar = client(
      {
        "POST /v1/orders/ord_1/invoice": () => new Response(null, { status: 202 }),
        "GET /v1/orders/ord_1/invoice": () => json(404, { detail: "not found" }),
      },
      [],
    );
    await expect(polar.invoiceUrl(order)).resolves.toBeUndefined();
  });
});
