/**
 * Checks every catalogue price against the live website. For each offering it asks engosoft.com the
 * same question its product page asks (`/product_section_1/get_pricelist_currency`), which answers
 * with the price list the site applies to this machine's country. Any difference is a mismatch to
 * fix before the bot may quote that price.
 *
 *   pnpm tsx tools/pilot/engosoft/verify-prices.ts
 *     → docs/pilot/engosoft/private/verify-<market>.json
 */
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { type CatalogEntry, MARKETS, type Market } from "./catalog";

const SITE = "https://engosoft.com";

export interface SitePrice {
  pricelistId: number;
  currency: string;
  price: number;
}

export interface Mismatch {
  code: string;
  name: string;
  label: string;
  variantId: number;
  expected: number | null;
  shown: number;
}

/** The market whose price list the site applied, or undefined for a list the catalogue does not use. */
export function marketOf(pricelistId: number): Market | undefined {
  return (Object.keys(MARKETS) as Market[]).find((m) => MARKETS[m].pricelistId === pricelistId);
}

/** Catalogue list prices (before discount) against what the site answered, for one market. */
export function compare(entry: CatalogEntry, market: Market, site: ReadonlyMap<number, SitePrice>): Mismatch[] {
  return entry.offerings.flatMap((o) => {
    const shown = site.get(o.variantId);
    if (!shown) return [];
    const expected = o.prices[market]?.listAmount ?? null;
    if (expected === shown.price || (expected === null && shown.price === 0)) return [];
    return [
      { code: entry.code, name: entry.nameAr, label: o.label, variantId: o.variantId, expected, shown: shown.price },
    ];
  });
}

async function sitePrice(templateId: number, variantId: number): Promise<SitePrice> {
  const res = await fetch(`${SITE}/product_section_1/get_pricelist_currency`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      method: "call",
      params: { product_template_id: templateId, product_id: variantId },
    }),
  });
  const body = (await res.json()) as {
    result?: {
      success?: boolean;
      pricelist_id: number;
      currency_name: string;
      price: number;
      product_variant_id: number;
    };
  };
  const r = body.result;
  if (!r?.success) throw new Error(`The site has no price answer for variant ${variantId}`);
  if (r.product_variant_id !== variantId)
    throw new Error(`The site priced variant ${r.product_variant_id}, not ${variantId}`);
  return { pricelistId: r.pricelist_id, currency: r.currency_name, price: r.price };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = new URL("../../../docs/pilot/engosoft/private/", import.meta.url);
  const { entries } = JSON.parse(readFileSync(new URL("catalog.json", root), "utf8")) as { entries: CatalogEntry[] };
  const site = new Map<number, SitePrice>();
  for (const o of entries.flatMap((e) => e.offerings))
    site.set(o.variantId, await sitePrice(o.templateId, o.variantId));
  const lists = new Set([...site.values()].map((s) => s.pricelistId));
  if (lists.size !== 1) throw new Error(`The site answered with ${lists.size} price lists; expected one per run.`);
  const [pricelistId] = [...lists];
  const market = marketOf(pricelistId as number);
  if (!market) throw new Error(`The site applied price list ${pricelistId}, which the catalogue does not cover.`);
  const mismatches = entries.flatMap((e) => compare(e, market, site));
  const out = fileURLToPath(new URL(`verify-${market}.json`, root));
  writeFileSync(
    out,
    `${JSON.stringify({ market, checkedAt: new Date().toISOString(), checked: site.size, mismatches }, null, 2)}\n`,
  );
  console.log(
    `${market}: ${site.size} offerings checked against engosoft.com, ${mismatches.length} mismatches → ${out}`,
  );
  if (mismatches.length > 0) process.exitCode = 1;
}
