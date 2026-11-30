/**
 * The catalogue as rows of the bot's `courses` table: what the price cards and the model's table
 * tool read. Rows stay under the platform's 16 KB limit by keeping each offering's next three cohorts.
 */
import { type CatalogEntry, MARKETS, type Market } from "./catalog";
import { PROFILE_COLUMNS } from "./course-profiles";

const MARKET_KEYS = Object.keys(MARKETS) as Market[];

export const COURSES_TABLE = {
  name: "courses",
  description: "Engosoft's published courses and exam simulators with website prices per market.",
  columns: [
    {
      name: "code",
      type: "string",
      required: true,
      unique: true,
      searchable: true,
      description: "Website course code",
    },
    { name: "nameAr", type: "string", required: true, searchable: true },
    { name: "nameEn", type: "string", searchable: true },
    { name: "kind", type: "enum", enumValues: ["course", "exam_simulator"], required: true },
    { name: "groups", type: "string", searchable: true, description: "Course groups (حزم) the website lists it under" },
    {
      name: "categories",
      type: "string",
      searchable: true,
      description: "Website categories, Arabic, comma separated",
    },
    {
      name: "modes",
      type: "string",
      searchable: true,
      description: "How it is sold: مسجّل, حضور أونلاين, حضور في الرياض, محاكي اختبار",
    },
    { name: "duration", type: "string" },
    { name: "language", type: "string" },
    { name: "instructors", type: "string", searchable: true },
    { name: "url", type: "string", required: true },
    // ADR-075: the course page as one column, so a pitch is one lookup instead of knowledge searches.
    ...PROFILE_COLUMNS,
    { name: "offerings", type: "json", required: true, description: "Modes with prices per market and next cohorts" },
    ...MARKET_KEYS.map((market) => ({
      name: `price${market}` as const,
      type: "number" as const,
      description: `Lowest website price in ${MARKETS[market].currency} for ${MARKETS[market].label} across the course's formats; empty when unpriced. Filter and sort budgets on it.`,
    })),
  ],
} as const;

export const COHORTS_PER_OFFERING = 3;

/**
 * The cheapest published price per market, as plain numbers. Prices also live inside `offerings`
 * (JSON), which the table cannot filter or sort, so without these columns "under 5000" was the
 * model's guess. Any format under the budget qualifies the course; the card shows every format.
 */
function lowestPrices(entry: CatalogEntry): Record<`price${Market}`, number | null> {
  return Object.fromEntries(
    MARKET_KEYS.map((market) => {
      const amounts = entry.offerings.flatMap((o) => (o.prices[market] ? [o.prices[market].amount] : []));
      return [`price${market}`, amounts.length ? Math.min(...amounts) : null];
    }),
  ) as Record<`price${Market}`, number | null>;
}

export function toRow(entry: CatalogEntry): Record<string, unknown> {
  return {
    code: entry.code,
    nameAr: entry.nameAr,
    nameEn: entry.nameEn,
    kind: entry.kind,
    categories: entry.categories.join("، "),
    groups: entry.groups.join("، "),
    modes: [...new Set(entry.offerings.map((o) => o.label))].join("، "),
    duration: entry.duration,
    language: entry.language,
    instructors: entry.instructors.join("، "),
    url: entry.url,
    offerings: entry.offerings.map((o) => ({
      mode: o.mode,
      label: o.label,
      prices: o.prices,
      cohorts: o.cohorts
        .slice(0, COHORTS_PER_OFFERING)
        .map((c) => ({ start: c.start, end: c.end, timezone: c.timezone, seatsLeft: c.seatsLeft, url: c.url })),
    })),
    ...lowestPrices(entry),
  };
}
