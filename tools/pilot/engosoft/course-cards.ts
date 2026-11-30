/**
 * The code card that shows course prices. The model never writes a price: it leaves through the
 * `showCourses` exit with course codes and the customer's market, and this card reads the catalogue
 * table and renders one card per course (a carousel for several) with the website's own prices,
 * the next cohorts and the course page. A code the table does not have is said plainly.
 */

import type { Market } from "./catalog";
import { sandboxSource } from "./sandbox-source";

export const CURRENCY_LABELS: Record<string, string> = { EGP: "جنيه", SAR: "ريال", AED: "درهم", USD: "دولار" };
export const MARKET_CODES: readonly Market[] = ["EG", "SA", "AE", "INTL"];

/**
 * The course picture engosoft.com shows on a course page: the product id is the number that ends the
 * page URL (`…-1112`). Only engosoft.com pages; anything else has no picture.
 */
export function courseImageUrl(pageUrl: string): string | undefined {
  const m = /^https:\/\/engosoft\.com\/shop\/[^?#]*-(\d+)\/?$/.exec(pageUrl);
  return m ? "https://engosoft.com/web/image/product.template/" + m[1] + "/image_512" : undefined;
}

/** Kept as a string so the same source runs in the sandbox (no imports there) and in tests. */
export const COURSE_CARDS_SOURCE = `${sandboxSource("courseImageUrl", courseImageUrl)}
const data = (event.exit && event.exit.data) || {};
const MARKETS = ${JSON.stringify(MARKET_CODES)};
const CURRENCY = ${JSON.stringify(CURRENCY_LABELS)};
const market = MARKETS.includes(data.market) ? data.market : MARKETS.includes(conversation.market) ? conversation.market : "";
if (market) conversation.market = market;
const codes = (Array.isArray(data.codes) ? data.codes : []).map((c) => String(c).trim()).filter(Boolean).slice(0, 5);
const rows = codes.length ? await tables.courses.find({ where: { code: { in: codes } }, limit: 10 }) : [];
const byCode = Object.fromEntries(rows.map((r) => [r.code, r]));
const money = (p) => String(p.amount).replace(/\\B(?=(\\d{3})+(?!\\d))/g, ",") + " " + (CURRENCY[p.currency] || p.currency);
const day = (iso) => {
  const d = new Date(String(iso).replace(" ", "T") + "Z");
  const months = ["يناير","فبراير","مارس","أبريل","مايو","يونيو","يوليو","أغسطس","سبتمبر","أكتوبر","نوفمبر","ديسمبر"];
  return d.getUTCDate() + " " + months[d.getUTCMonth()];
};
const cards = [];
const missing = [];
for (const code of codes) {
  const row = byCode[code];
  if (!row) { missing.push(code); continue; }
  const lines = [];
  for (const o of Array.isArray(row.offerings) ? row.offerings : []) {
    const price = market ? o.prices && o.prices[market] : null;
    let line = o.label + ": " + (price ? money(price) : market ? "السعر يؤكده فريق المبيعات" : "اختر بلدك لعرض السعر");
    if (price && price.discountPercent > 0) line += " بدلاً من " + money({ amount: price.listAmount, currency: price.currency });
    const next = Array.isArray(o.cohorts) ? o.cohorts[0] : undefined;
    if (next) line += " · أقرب دفعة " + day(next.start);
    lines.push(line);
  }
  const imageUrl = courseImageUrl(String(row.url));
  cards.push({
    title: String(row.nameAr).slice(0, 120),
    subtitle: lines.join("\\n").slice(0, 300),
    ...(imageUrl ? { imageUrl } : {}),
    actions: [{ type: "url", label: "صفحة الدورة والتسجيل", value: row.url }],
  });
}
if (cards.length === 1) say({ type: "card", ...cards[0] });
else if (cards.length > 1) say({ type: "carousel", items: cards });
if (missing.length) say({ type: "text", format: "plain", text: "لم أجد في كتالوج إنجوسوفت دورة بالكود " + missing.join("، ") + ". اكتب لي اسم الدورة وسأبحث عنها." });
if (!codes.length) say({ type: "text", format: "plain", text: "لم يصلني اسم الدورة. اكتب لي اسمها وسأعرض لك سعرها." });
conversation.lastCourseCodes = codes.filter((c) => byCode[c]);`;
