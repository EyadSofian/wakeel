import type { Currency, DealSummary, Stage } from "@wakeel/contracts/browser";

/**
 * The weighted forecast (ADR-119 §4): each open stage's value times the chance a deal there is won.
 * A stage without a probability takes its share of the way through the open stages, short of
 * certainty (of four stages: 20, 40, 60, 80 %), since no open stage is a won deal. A pipeline
 * nobody configured still gives a sensible figure.
 * Money is never added across currencies; the database totals are per stage and per currency, so
 * the figure covers every open deal, not only the page on screen.
 */
export function stageProbability(stage: Pick<Stage, "probability">, index: number, openStages: number): number {
  if (stage.probability !== null) return stage.probability;
  if (openStages <= 0) return 0;
  return Math.round(((index + 1) / (openStages + 1)) * 100);
}

export interface MoneyTotal {
  currency: Currency;
  amountMinor: number;
}

/** Weighted open value per currency, largest first. */
export function weightedTotals(
  stages: readonly Pick<Stage, "id" | "probability">[],
  totalsByStage: DealSummary["openTotalsByStage"],
): MoneyTotal[] {
  const chance = new Map(stages.map((s, i) => [s.id, stageProbability(s, i, stages.length)]));
  const sums = new Map<Currency, number>();
  for (const t of totalsByStage) {
    const p = chance.get(t.stageId);
    if (p === undefined) continue;
    sums.set(t.currency, (sums.get(t.currency) ?? 0) + Math.round((t.amountMinor * p) / 100));
  }
  return [...sums]
    .map(([currency, amountMinor]) => ({ currency, amountMinor }))
    .sort((a, b) => b.amountMinor - a.amountMinor);
}

/** One deal's weighted value, or null when it has no value or its stage is not open. */
export function weightedValue(
  value: MoneyTotal | null,
  stageId: string,
  stages: readonly Pick<Stage, "id" | "probability">[],
): MoneyTotal | null {
  const i = stages.findIndex((s) => s.id === stageId);
  const stage = stages[i];
  if (!value || !stage) return null;
  return {
    currency: value.currency,
    amountMinor: Math.round((value.amountMinor * stageProbability(stage, i, stages.length)) / 100),
  };
}

export type DealSortKey = "title" | "contact" | "stage" | "value" | "weighted" | "close" | "age";
export type SortDir = "asc" | "desc";

/**
 * Orders the table's rows. Values in different currencies are not comparable, so they are grouped
 * by currency in a fixed order and sorted by amount within each; rows without the field sort last
 * in either direction.
 */
export function sortDeals<
  D extends {
    title: string;
    contactName: string | null;
    stageId: string;
    value: MoneyTotal | null;
    expectedCloseOn: string | null;
    createdAt: string;
    history: readonly { at: string }[];
  },
>(
  rows: readonly D[],
  key: DealSortKey,
  dir: SortDir,
  stages: readonly Pick<Stage, "id" | "probability">[],
  locale: string,
): D[] {
  const position = new Map(stages.map((s, i) => [s.id, i]));
  const text = new Intl.Collator(locale, { sensitivity: "base", numeric: true });
  const since = (d: D) => new Date(d.history.at(-1)?.at ?? d.createdAt).getTime();
  const money = (m: MoneyTotal | null) => m;
  const pick = (d: D): string | number | MoneyTotal | null => {
    switch (key) {
      case "title":
        return d.title;
      case "contact":
        return d.contactName;
      case "stage":
        return position.get(d.stageId) ?? null;
      case "value":
        return money(d.value);
      case "weighted":
        return weightedValue(d.value, d.stageId, stages);
      case "close":
        return d.expectedCloseOn;
      case "age":
        // Longest in stage first when ascending reads "oldest first", so compare the start time inverted.
        return -since(d);
    }
  };
  const compare = (a: ReturnType<typeof pick>, b: ReturnType<typeof pick>): number => {
    if (typeof a === "number" && typeof b === "number") return a - b;
    if (typeof a === "string" && typeof b === "string") return text.compare(a, b);
    if (a && b && typeof a === "object" && typeof b === "object")
      return a.currency === b.currency ? a.amountMinor - b.amountMinor : a.currency.localeCompare(b.currency);
    return 0;
  };
  return [...rows].sort((x, y) => {
    const a = pick(x);
    const b = pick(y);
    if (a === null || a === undefined) return b === null || b === undefined ? 0 : 1;
    if (b === null || b === undefined) return -1;
    // Currencies keep a fixed order in both directions; only the amount within one follows `dir`.
    if (typeof a === "object" && typeof b === "object" && a.currency !== b.currency)
      return a.currency.localeCompare(b.currency);
    const c = compare(a, b);
    return dir === "asc" ? c : -c;
  });
}
