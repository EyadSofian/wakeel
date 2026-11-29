/**
 * The Engosoft course catalogue, read from the Odoo that runs engosoft.com: every published course
 * and exam simulator, each way it is sold (recorded, online, in Riyadh), its price in each
 * of the website's four markets, its page, instructors and upcoming cohorts.
 *
 * Prices are never estimated. A price exists only when the website's own pricelist has a fixed rule
 * for that variant or product; anything else is `null`, and the bot says the team will confirm it.
 *
 *   pnpm tsx tools/pilot/engosoft/catalog.ts --env-file docs/pilot/engosoft/private/.env
 *     → docs/pilot/engosoft/private/catalog.json
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { connectOdoo, type Odoo, odooConfigFromEnv } from "./odoo";

/** The website's markets and the pricelist engosoft.com applies to each (website_id = Engosoft). */
export const MARKETS = {
  EG: { pricelistId: 28, currency: "EGP", label: "مصر" },
  SA: { pricelistId: 9, currency: "SAR", label: "السعودية" },
  AE: { pricelistId: 29, currency: "AED", label: "الإمارات" },
  INTL: { pricelistId: 27, currency: "USD", label: "باقي الدول" },
} as const;
export type Market = keyof typeof MARKETS;

export type Mode = "recorded" | "online" | "offline_riyadh" | "attendance" | "exam_simulator";

export const MODE_LABELS: Record<Mode, string> = {
  recorded: "مسجّل",
  online: "حضور أونلاين (مباشر)",
  offline_riyadh: "حضور في الرياض",
  attendance: "حضور",
  exam_simulator: "محاكي اختبار",
};

type Many2one = [number, string] | false;

export interface RawTemplate {
  id: number;
  name: string;
  nameAr: string;
  default_code: string | false;
  course_type: "recorded" | "attendance" | "attendance_recorded" | "exam_simulator" | false;
  website_url: string;
  public_categ_ids: number[];
  event_id: Many2one;
  subtitleAr: string | false;
  durationAr: string | false;
  languageAr: string | false;
  recorded_instructor_ids: number[];
  attendance_instructor_ids: number[];
  recorded_discount: number;
  online_discount: number;
  onsite_discount: number;
}
export interface RawVariant {
  id: number;
  product_tmpl_id: Many2one;
  product_template_attribute_value_ids: number[];
  active: boolean;
}
export interface RawAttributeValue {
  id: number;
  name: string;
  attribute_id: Many2one;
}
export interface RawPricelistItem {
  pricelist_id: Many2one;
  applied_on: "0_product_variant" | "1_product" | "2_product_category" | "3_global";
  product_tmpl_id: Many2one;
  product_id: Many2one;
  compute_price: "fixed" | "percentage" | "formula";
  fixed_price: number;
  min_quantity: number;
  date_start: string | false;
  date_end: string | false;
}
export interface RawCohort {
  variantId: number;
  eventId: number;
  name: string;
  date_begin: string;
  date_end: string;
  date_tz: string | false;
  seats_available: number;
  seats_limited: boolean;
  address: string | false;
  website_url: string;
}
export interface RawCatalog {
  fetchedAt: string;
  templates: RawTemplate[];
  /** Variants of the published templates and of their linked event products. */
  variants: RawVariant[];
  attributeValues: RawAttributeValue[];
  items: RawPricelistItem[];
  categories: { id: number; nameAr: string }[];
  instructors: { id: number; name: string }[];
  cohorts: RawCohort[];
}

export interface Price {
  /** What the customer pays: the list price after the website's discount for this mode, rounded up as the site does. */
  amount: number;
  currency: string;
  /** The pricelist price before the discount. */
  listAmount: number;
  /** The website's discount for this mode, in percent (0 when none). */
  discountPercent: number;
}
export interface Offering {
  mode: Mode;
  label: string;
  /** Odoo product.product id: the variant a customer buys. */
  variantId: number;
  /** Its product.template: the course itself, or the course's linked event product. */
  templateId: number;
  prices: Record<Market, Price | null>;
  cohorts: {
    name: string;
    start: string;
    end: string;
    timezone: string;
    seatsLeft: number | null;
    place: string;
    url: string;
  }[];
}
export interface CatalogEntry {
  /** The website's course code, e.g. "110"; falls back to the template id when Odoo has none. */
  code: string;
  odooId: number;
  kind: "course" | "exam_simulator";
  /** The course groups ("حزم") the website lists it under. */
  groups: string[];
  nameAr: string;
  nameEn: string;
  categories: string[];
  subtitle: string;
  duration: string;
  language: string;
  instructors: string[];
  url: string;
  offerings: Offering[];
  /** Why a human should look at this entry before the bot quotes it. Empty when it is clean. */
  review: string[];
}

const SITE = "https://engosoft.com";

/** Strips Odoo's "[110] " code prefix and stray whitespace from a name. */
export function cleanName(name: string): string {
  return name
    .replace(/^\s*\[[^\]]*\]\s*/u, "")
    .replace(/\s+/gu, " ")
    .trim();
}

function text(value: string | false | undefined): string {
  return typeof value === "string" ? value.replace(/\s+/gu, " ").trim() : "";
}

function activeOn(item: RawPricelistItem, today: string): boolean {
  if (item.compute_price !== "fixed" || item.min_quantity > 1) return false;
  if (item.date_start && item.date_start.slice(0, 10) > today) return false;
  if (item.date_end && item.date_end.slice(0, 10) < today) return false;
  return true;
}

/**
 * The price engosoft.com shows for one variant in one market, by Odoo's own precedence: a rule on
 * the variant, then a rule on its product. No rule means no published price (`null`), never a guess.
 */
export function resolvePrice(
  items: readonly RawPricelistItem[],
  market: Market,
  variantId: number,
  templateId: number,
  today: string,
  discountPercent = 0,
): Price | null {
  const { pricelistId, currency } = MARKETS[market];
  const inList = items.filter((i) => i.pricelist_id && i.pricelist_id[0] === pricelistId && activeOn(i, today));
  const variant = inList.find(
    (i) => i.applied_on === "0_product_variant" && i.product_id && i.product_id[0] === variantId,
  );
  const template = inList.find(
    (i) => i.applied_on === "1_product" && i.product_tmpl_id && i.product_tmpl_id[0] === templateId,
  );
  const rule = variant ?? template;
  if (!rule || rule.fixed_price <= 0) return null;
  // The product page shows Math.ceil(price) after the mode's discount (product_section_1.js).
  const amount = Math.ceil(rule.fixed_price * (1 - discountPercent / 100));
  return { amount, currency, listAmount: rule.fixed_price, discountPercent };
}

/** The website's discount for a mode: recorded, online or on site (product.template fields). */
export function discountFor(
  t: Pick<RawTemplate, "recorded_discount" | "online_discount" | "onsite_discount">,
  mode: Mode,
): number {
  if (mode === "online") return t.online_discount || 0;
  if (mode === "offline_riyadh" || mode === "attendance") return t.onsite_discount || 0;
  return t.recorded_discount || 0;
}

/**
 * The selling mode a variant stands for. A course's own variants are its recorded (or exam simulator)
 * product, whatever other attribute lines the template carries (Odoo puts "Online Attendance" on
 * them too); attendance modes come only from the linked event product's variants.
 */
export function modeOf(
  values: readonly RawAttributeValue[],
  courseType: RawTemplate["course_type"],
  isEvent: boolean,
): Mode {
  if (!isEvent) return courseType === "exam_simulator" ? "exam_simulator" : "recorded";
  const names = values.filter((v) => v.attribute_id && v.attribute_id[1] !== "Brand").map((v) => v.name.toLowerCase());
  if (names.some((n) => n.includes("offline"))) return "offline_riyadh";
  if (names.some((n) => n.includes("online"))) return "online";
  return "attendance";
}

export function buildCatalog(raw: RawCatalog, today = raw.fetchedAt.slice(0, 10)): CatalogEntry[] {
  const values = new Map(raw.attributeValues.map((v) => [v.id, v]));
  const categories = new Map(raw.categories.map((c) => [c.id, c.nameAr]));
  const instructors = new Map(raw.instructors.map((i) => [i.id, i.name]));
  const variantsOf = (templateId: number) =>
    raw.variants.filter((v) => v.active && v.product_tmpl_id && v.product_tmpl_id[0] === templateId);

  return raw.templates.map((t) => {
    const review: string[] = [];
    const offer = (variant: RawVariant, templateId: number, isEvent: boolean): Offering => {
      const attrs = variant.product_template_attribute_value_ids.flatMap((id) => values.get(id) ?? []);
      const mode = modeOf(attrs, t.course_type, isEvent);
      const prices = Object.fromEntries(
        (Object.keys(MARKETS) as Market[]).map((m) => [
          m,
          resolvePrice(raw.items, m, variant.id, templateId, today, discountFor(t, mode)),
        ]),
      ) as Record<Market, Price | null>;
      const cohorts = raw.cohorts
        .filter((c) => c.variantId === variant.id && c.date_begin.slice(0, 10) >= today)
        .sort((a, b) => a.date_begin.localeCompare(b.date_begin))
        .map((c) => ({
          name: c.name,
          start: c.date_begin,
          end: c.date_end,
          timezone: c.date_tz || "Asia/Riyadh",
          seatsLeft: c.seats_limited ? c.seats_available : null,
          place: text(c.address),
          url: `${SITE}${c.website_url}`,
        }));
      return { mode, label: MODE_LABELS[mode], variantId: variant.id, templateId, prices, cohorts };
    };

    const offerings = variantsOf(t.id).map((v) => offer(v, t.id, false));
    if (t.event_id && (t.course_type === "attendance" || t.course_type === "attendance_recorded")) {
      const eventTemplate = t.event_id[0];
      for (const v of variantsOf(eventTemplate)) offerings.push(offer(v, eventTemplate, true));
    }
    if (offerings.length === 0) review.push("no active variant");
    const unpriced = offerings.filter((o) => Object.values(o.prices).every((p) => p === null));
    for (const o of unpriced) review.push(`${o.label}: no price in any market`);

    const kind: CatalogEntry["kind"] = t.course_type === "exam_simulator" ? "exam_simulator" : "course";
    // "Brand" values name the course group the website sells together, e.g. "حزم دورات الكهرباء".
    const groups = [
      ...new Set(
        variantsOf(t.id).flatMap((v) =>
          v.product_template_attribute_value_ids.flatMap((id) => {
            const a = values.get(id);
            return a?.attribute_id && a.attribute_id[1] === "Brand" ? [a.name.trim()] : [];
          }),
        ),
      ),
    ];
    const people = [
      ...new Set(
        [...t.recorded_instructor_ids, ...t.attendance_instructor_ids].flatMap((id) => instructors.get(id) ?? []),
      ),
    ];
    return {
      code: t.default_code ? String(t.default_code) : `tmpl-${t.id}`,
      odooId: t.id,
      kind,
      nameAr: cleanName(t.nameAr || t.name),
      nameEn: cleanName(t.name),
      categories: t.public_categ_ids.flatMap((id) => categories.get(id) ?? []),
      groups,
      subtitle: text(t.subtitleAr),
      duration: text(t.durationAr),
      language: text(t.languageAr),
      instructors: people,
      url: `${SITE}${t.website_url}`,
      offerings,
      review,
    };
  });
}

/** Everything buildCatalog needs, in as few calls as Odoo allows. */
export async function fetchRawCatalog(odoo: Odoo, now = new Date()): Promise<RawCatalog> {
  const ar = { context: { lang: "ar_001" } };
  const base = await odoo.call<
    (Omit<RawTemplate, "nameAr" | "subtitleAr" | "durationAr" | "languageAr"> & { website_published: boolean })[]
  >("product.template", "search_read", [[["website_published", "=", true]]], {
    fields: [
      "name",
      "default_code",
      "course_type",
      "website_url",
      "public_categ_ids",
      "event_id",
      "recorded_instructor_ids",
      "attendance_instructor_ids",
      "recorded_discount",
      "online_discount",
      "onsite_discount",
      "website_published",
    ],
    order: "website_sequence",
  });
  const arabic = await odoo.call<
    {
      id: number;
      name: string;
      course_subtitle: string | false;
      course_duration_text: string | false;
      course_language_text: string | false;
    }[]
  >("product.template", "read", [base.map((t) => t.id)], {
    fields: ["name", "course_subtitle", "course_duration_text", "course_language_text"],
    ...ar,
  });
  const arById = new Map(arabic.map((a) => [a.id, a]));
  const templates: RawTemplate[] = base.map((t) => {
    const a = arById.get(t.id);
    return {
      ...t,
      nameAr: a?.name ?? t.name,
      subtitleAr: a?.course_subtitle ?? false,
      durationAr: a?.course_duration_text ?? false,
      languageAr: a?.course_language_text ?? false,
    };
  });

  const templateIds = [...new Set(templates.flatMap((t) => [t.id, ...(t.event_id ? [t.event_id[0]] : [])]))];
  const variants = await odoo.call<RawVariant[]>(
    "product.product",
    "search_read",
    [[["product_tmpl_id", "in", templateIds]]],
    { fields: ["product_tmpl_id", "product_template_attribute_value_ids", "active"] },
  );
  const attributeValues = await odoo.call<RawAttributeValue[]>(
    "product.template.attribute.value",
    "search_read",
    [[["product_tmpl_id", "in", templateIds]]],
    { fields: ["name", "attribute_id"] },
  );
  const variantIds = variants.map((v) => v.id);
  const pricelists = Object.values(MARKETS).map((m) => m.pricelistId);
  const items = await odoo.call<RawPricelistItem[]>(
    "product.pricelist.item",
    "search_read",
    [
      [
        ["pricelist_id", "in", pricelists],
        "|",
        ["product_id", "in", variantIds],
        ["product_tmpl_id", "in", templateIds],
      ],
    ],
    {
      fields: [
        "pricelist_id",
        "applied_on",
        "product_tmpl_id",
        "product_id",
        "compute_price",
        "fixed_price",
        "min_quantity",
        "date_start",
        "date_end",
      ],
    },
  );
  const categoryIds = [...new Set(templates.flatMap((t) => t.public_categ_ids))];
  const categories = (
    await odoo.call<{ id: number; name: string }[]>("product.public.category", "read", [categoryIds], {
      fields: ["name"],
      ...ar,
    })
  ).map((c) => ({ id: c.id, nameAr: c.name }));
  const instructorIds = [
    ...new Set(templates.flatMap((t) => [...t.recorded_instructor_ids, ...t.attendance_instructor_ids])),
  ];
  const instructors = instructorIds.length
    ? await odoo.call<{ id: number; name: string }[]>("hr.employee", "read", [instructorIds], {
        fields: ["name"],
        ...ar,
      })
    : [];

  const tickets = await odoo.call<{ event_id: Many2one; product_id: Many2one }[]>(
    "event.event.ticket",
    "search_read",
    [[["product_id", "in", variantIds]]],
    { fields: ["event_id", "product_id"] },
  );
  const eventIds = [...new Set(tickets.flatMap((t) => (t.event_id ? [t.event_id[0]] : [])))];
  const today = now.toISOString().slice(0, 10);
  const events = eventIds.length
    ? await odoo.call<
        {
          id: number;
          name: string;
          date_begin: string;
          date_end: string;
          date_tz: string | false;
          seats_available: number;
          seats_limited: boolean;
          address_id: Many2one;
          website_url: string;
        }[]
      >(
        "event.event",
        "search_read",
        [
          [
            ["id", "in", eventIds],
            ["date_begin", ">=", today],
            ["website_published", "=", true],
          ],
        ],
        {
          fields: [
            "name",
            "date_begin",
            "date_end",
            "date_tz",
            "seats_available",
            "seats_limited",
            "address_id",
            "website_url",
          ],
          order: "date_begin",
        },
      )
    : [];
  const eventById = new Map(events.map((e) => [e.id, e]));
  const cohorts: RawCohort[] = tickets.flatMap((t) => {
    const e = t.event_id ? eventById.get(t.event_id[0]) : undefined;
    if (!e || !t.product_id) return [];
    return [
      {
        variantId: t.product_id[0],
        eventId: e.id,
        name: e.name,
        date_begin: e.date_begin,
        date_end: e.date_end,
        date_tz: e.date_tz,
        seats_available: e.seats_available,
        seats_limited: e.seats_limited,
        address: e.address_id ? e.address_id[1] : false,
        website_url: e.website_url,
      },
    ];
  });

  return {
    fetchedAt: now.toISOString(),
    templates,
    variants,
    attributeValues,
    items,
    categories,
    instructors,
    cohorts,
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const odoo = await connectOdoo(odooConfigFromEnv());
  const raw = await fetchRawCatalog(odoo);
  const catalog = buildCatalog(raw);
  const out = fileURLToPath(new URL("../../../docs/pilot/engosoft/private/catalog.json", import.meta.url));
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, `${JSON.stringify({ fetchedAt: raw.fetchedAt, entries: catalog }, null, 2)}\n`);
  writeFileSync(out.replace("catalog.json", "catalog.raw.json"), `${JSON.stringify(raw)}\n`);
  const priced = catalog.filter((c) => c.offerings.some((o) => Object.values(o.prices).some(Boolean)));
  console.log(
    `${catalog.length} entries (${priced.length} with a price), ${catalog.reduce((n, c) => n + c.offerings.length, 0)} offerings, ${raw.cohorts.length} upcoming cohort links; ${catalog.filter((c) => c.review.length).length} need review. → ${out}`,
  );
}
