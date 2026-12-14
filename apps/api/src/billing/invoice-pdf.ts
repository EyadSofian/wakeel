import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { BRAND } from "@wakeel/config";
import PDFDocument from "pdfkit";

/**
 * Wakeelk's invoice as a PDF (ADR-106 amendment 10).
 *
 * Polar is the merchant of record: it sells, charges tax and issues the legal invoice. This document
 * restates that sale in Wakeelk's own layout, so the customer has one branded PDF in their dashboard,
 * and it says on its face that the sale was made through Polar. Every figure comes from Polar's order;
 * nothing here computes money.
 *
 * The layout is the ordinary invoice layout (number and dates, seller, bill-to, a line table,
 * totals). Fonts: Plus Jakarta Sans for Latin and IBM Plex Sans Arabic for Arabic, both under the SIL
 * Open Font License, from the @fontsource packages the site already uses.
 */

export interface InvoiceAddress {
  line1: string | null;
  line2: string | null;
  postalCode: string | null;
  city: string | null;
  state: string | null;
  country: string | null;
}

export interface InvoiceLine {
  label: string;
  /** Amount in cents, before tax. */
  amount: number;
  periodStart: Date | null;
  periodEnd: Date | null;
}

export interface InvoiceData {
  number: string;
  issuedAt: Date;
  /** Paid in full: the header says "Paid", not "due". */
  paid: boolean;
  currency: string;
  billTo: { name: string | null; email: string | null; address: InvoiceAddress | null };
  lines: InvoiceLine[];
  subtotal: number;
  discount: number;
  tax: number;
  total: number;
  refunded: number;
}

const ASSETS = fileURLToPath(new URL("../../assets/invoice/", import.meta.url));
const asset = (name: string) => readFileSync(`${ASSETS}${name}`);
// Read once: a few dozen kilobytes, used by every invoice.
const FONTS = {
  regular: asset("plus-jakarta-sans-latin-400-normal.woff"),
  bold: asset("plus-jakarta-sans-latin-600-normal.woff"),
  arabic: asset("ibm-plex-sans-arabic-arabic-400-normal.woff"),
  arabicBold: asset("ibm-plex-sans-arabic-arabic-600-normal.woff"),
};
const LOGO = asset("wakeelk-logo.png");

const INK = "#111111";
const MUTED = "#555555";
const RULE = "#D9D9D9";
const REGIONS = new Intl.DisplayNames(["en"], { type: "region" });
const countryName = (code: string | null | undefined): string | null => {
  if (!code) return null;
  try {
    return REGIONS.of(code.toUpperCase()) ?? code;
  } catch {
    return code;
  }
};
const ARABIC = /[؀-ۿݐ-ݿﭐ-﷿ﹰ-﻿]/;

const money = (cents: number, currency: string) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: currency.toUpperCase() }).format(cents / 100);
const day = (d: Date) =>
  new Intl.DateTimeFormat("en-US", { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" }).format(d);
const shortDay = (d: Date) =>
  new Intl.DateTimeFormat("en-US", { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" }).format(d);

/**
 * The seller block under Wakeelk's name: the contact email and nothing else. No person, address or
 * country goes on an invoice (Eyad, 2026-12-14); Polar, named under the amount, is the merchant of
 * record and holds the rest.
 */
export const sellerLines = (): string[] => [BRAND.contactEmail];

/** Renders the invoice and resolves with the PDF's bytes. */
export function renderInvoicePdf(data: InvoiceData): Promise<Buffer> {
  const doc = new PDFDocument({
    size: "A4",
    margins: { top: 48, bottom: 48, left: 48, right: 48 },
    info: { Title: `Invoice ${data.number}`, Author: BRAND.name, Creator: BRAND.name },
  });
  doc.registerFont("regular", FONTS.regular);
  doc.registerFont("bold", FONTS.bold);
  doc.registerFont("arabic", FONTS.arabic);
  doc.registerFont("arabicBold", FONTS.arabicBold);

  const chunks: Buffer[] = [];
  doc.on("data", (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });

  const left = doc.page.margins.left;
  const right = doc.page.width - doc.page.margins.right;
  const width = right - left;
  const cur = data.currency.toUpperCase();

  /** Writes a line in the font its script needs. Arabic is shaped and set right to left by fontkit. */
  const text = (
    value: string,
    x: number,
    y: number,
    opts: PDFKit.Mixins.TextOptions & { bold?: boolean; size?: number; color?: string } = {},
  ) => {
    const { bold, size, color, ...rest } = opts;
    const arabic = ARABIC.test(value);
    doc
      .font(arabic ? (bold ? "arabicBold" : "arabic") : bold ? "bold" : "regular")
      .fontSize(size ?? 10)
      .fillColor(color ?? INK)
      .text(value, x, y, { lineBreak: false, ...(arabic ? { features: ["rtla"] } : {}), ...rest });
  };

  // Header: title and logo.
  text("Invoice", left, 48, { bold: true, size: 24 });
  doc.image(LOGO, right - 44, 44, { width: 44, height: 44 });
  text(BRAND.name, right - 160, 58, { bold: true, size: 14, width: 108, align: "right" });

  // Number and dates.
  let y = 104;
  const meta: [string, string][] = [
    ["Invoice number", data.number],
    ["Date of issue", day(data.issuedAt)],
    [data.paid ? "Date paid" : "Date due", day(data.issuedAt)],
  ];
  for (const [k, v] of meta) {
    text(k, left, y, { bold: true });
    text(v, left + 110, y);
    y += 15;
  }

  // Seller and bill-to.
  y += 22;
  const col2 = left + width / 2;
  text(BRAND.name, left, y, { bold: true });
  text("Bill to", col2, y, { bold: true });
  const seller = sellerLines();
  const a = data.billTo.address;
  const buyer = [
    data.billTo.name,
    a?.line1 ?? null,
    a?.line2 ?? null,
    [a?.city, a?.state, a?.postalCode].filter(Boolean).join(" ") || null,
    countryName(a?.country),
    data.billTo.email,
  ].filter((l): l is string => typeof l === "string" && l.trim() !== "");
  const rows = Math.max(seller.length, buyer.length);
  for (let i = 0; i < rows; i++) {
    const yy = y + 16 + i * 14;
    if (seller[i]) text(seller[i] as string, left, yy, { color: MUTED, width: width / 2 - 12 });
    if (buyer[i]) text(buyer[i] as string, col2, yy, { color: MUTED, width: width / 2 });
  }
  y += 16 + rows * 14 + 26;

  // The headline amount.
  const headline = data.paid
    ? `${money(data.total, cur)} ${cur} paid on ${day(data.issuedAt)}`
    : `${money(data.total, cur)} ${cur} due ${day(data.issuedAt)}`;
  text(headline, left, y, { bold: true, size: 15 });
  y += 26;
  text("Sold through Polar Software, Inc., merchant of record for this purchase.", left, y, {
    size: 9,
    color: MUTED,
  });
  y += 30;

  // Line table.
  const cQty = right - 190;
  const cUnit = right - 140;
  text("Description", left, y, { size: 9, color: MUTED });
  text("Qty", cQty, y, { size: 9, color: MUTED, width: 30, align: "right" });
  text("Unit price", cUnit, y, { size: 9, color: MUTED, width: 70, align: "right" });
  text("Amount", right - 70, y, { size: 9, color: MUTED, width: 70, align: "right" });
  y += 15;
  doc.moveTo(left, y).lineTo(right, y).lineWidth(1).strokeColor(INK).stroke();
  y += 9;
  for (const line of data.lines) {
    text(line.label, left, y, { width: cQty - left - 12 });
    text("1", cQty, y, { width: 30, align: "right" });
    text(money(line.amount, cur), cUnit, y, { width: 70, align: "right" });
    text(money(line.amount, cur), right - 70, y, { width: 70, align: "right" });
    if (line.periodStart && line.periodEnd) {
      text(`${shortDay(line.periodStart)} – ${shortDay(line.periodEnd)}`, left, y + 14, { color: MUTED });
      y += 14;
    }
    y += 24;
  }

  // Totals.
  y += 6;
  const tx = left + width / 2;
  const totals: [string, string, boolean][] = [["Subtotal", money(data.subtotal, cur), false]];
  if (data.discount > 0) totals.push(["Discount", `−${money(data.discount, cur)}`, false]);
  // Polar prices can include tax (Saudi VAT, for one): then the total equals the subtotal, and a
  // plain "Tax" row between them reads as if it were missing from the sum.
  const taxIncluded = data.tax > 0 && data.total === data.subtotal - data.discount;
  if (data.tax > 0 && !taxIncluded) totals.push(["Tax", money(data.tax, cur), false]);
  totals.push(["Total", money(data.total, cur), false]);
  if (taxIncluded) totals.push(["Includes tax", money(data.tax, cur), false]);
  if (data.refunded > 0) totals.push(["Refunded", `−${money(data.refunded, cur)}`, false]);
  totals.push([data.paid ? "Amount paid" : "Amount due", `${money(data.total - data.refunded, cur)} ${cur}`, true]);
  for (const [k, v, strong] of totals) {
    doc.moveTo(tx, y).lineTo(right, y).lineWidth(0.5).strokeColor(RULE).stroke();
    y += 5;
    text(k, tx, y, { bold: strong });
    text(v, right - 140, y, { bold: strong, width: 140, align: "right" });
    y += 17;
  }

  // Footer.
  const fy = doc.page.height - doc.page.margins.bottom - 22;
  doc
    .moveTo(left, fy - 12)
    .lineTo(right, fy - 12)
    .lineWidth(0.5)
    .strokeColor(RULE)
    .stroke();
  text(`${data.number} · ${headline}`, left, fy, { size: 8, color: MUTED, width: width - 80 });
  text("Page 1 of 1", right - 80, fy, { size: 8, color: MUTED, width: 80, align: "right" });

  doc.end();
  return done;
}

/** The invoice for a Polar order. A line without its own label falls back to the order's description. */
export function invoiceFromOrder(order: import("./polar").PolarOrder): InvoiceData {
  const i = order.invoice;
  const lines: InvoiceLine[] =
    i.items.length > 0
      ? i.items.map((item) => ({
          label: item.label || order.description,
          amount: item.amount,
          periodStart: item.start ? new Date(item.start) : null,
          periodEnd: item.end ? new Date(item.end) : null,
        }))
      : [{ label: order.description, amount: i.subtotalAmount, periodStart: null, periodEnd: null }];
  return {
    number: order.invoiceNumber ?? `WAKEELK-${order.id.replace(/-/g, "").slice(0, 10).toUpperCase()}`,
    issuedAt: new Date(order.createdAt),
    paid: order.paid,
    currency: order.currency,
    billTo: {
      name: i.billingName ?? i.customerName,
      email: i.customerEmail,
      address: i.billingAddress,
    },
    lines,
    subtotal: i.subtotalAmount,
    discount: i.discountAmount,
    tax: i.taxAmount,
    total: order.totalAmount,
    refunded: order.refundedAmount,
  };
}
