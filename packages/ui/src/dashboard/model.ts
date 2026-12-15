/**
 * The arithmetic behind the dashboard widgets (ADR-092), kept pure so it is tested without a screen:
 * where a chart's points and pills go, how full a progress bar is and which status it shows, which
 * greeting fits the hour, and how a big number is written.
 */

/** One day on a chart, in percent of the plot box, so HTML pills and the SVG line share it. */
export interface ChartPoint {
  index: number;
  value: number;
  /** 0 at the start edge, 100 at the end edge. */
  x: number;
  /** 0 at the top, 100 at the bottom. */
  y: number;
}

export interface ChartGeometry {
  points: ChartPoint[];
  /** The line through the points, in a 100 × 100 box (draw with preserveAspectRatio="none"). */
  line: string;
  /** The line closed down to the baseline, for the soft fill under it. */
  area: string;
  /** The value the top of the box stands for. */
  max: number;
}

/**
 * Lays a series out in a 100 × 100 box. Points keep `inset` percent clear at both ends so a pill on
 * the first or last day is not cut, and `headroom` percent above the highest point for its pill.
 * The curve uses horizontal tangents at every point, so it never overshoots below zero or above a
 * peak: a chart never shows a value that is not in the data.
 */
export function chartGeometry(
  values: readonly number[],
  {
    inset = 6,
    headroom = 24,
    floor = 8,
    scale,
  }: {
    inset?: number;
    headroom?: number;
    floor?: number;
    /** The value the top of the box stands for, so two series share one scale. */
    scale?: number;
  } = {},
): ChartGeometry {
  const n = values.length;
  const max = Math.max(1, scale ?? 0, ...values);
  const span = 100 - 2 * inset;
  const plot = 100 - headroom - floor;
  const points = values.map((value, index) => ({
    index,
    value,
    x: n === 1 ? 50 : inset + (index / (n - 1)) * span,
    y: headroom + (1 - value / max) * plot,
  }));
  if (points.length === 0) return { points, line: "", area: "", max };
  const f = (v: number) => Number(v.toFixed(2));
  const [first] = points as [ChartPoint, ...ChartPoint[]];
  let line = `M${f(first.x)},${f(first.y)}`;
  for (let i = 1; i < points.length; i++) {
    const p = points[i - 1] as ChartPoint;
    const c = points[i] as ChartPoint;
    const mx = f((p.x + c.x) / 2);
    line += ` C${mx},${f(p.y)} ${mx},${f(c.y)} ${f(c.x)},${f(c.y)}`;
  }
  const last = points[points.length - 1] as ChartPoint;
  const area = `${line} L${f(last.x)},100 L${f(first.x)},100 Z`;
  return { points, line, area, max };
}

export type ProgressTone = "normal" | "warning" | "error";

export interface Progress {
  /** 0–1, or null when there is no limit to measure against. */
  ratio: number | null;
  /** Whole percent for the label, capped at 100 for the bar but not for the text. */
  percent: number | null;
  tone: ProgressTone;
}

/**
 * How full a quota is (ADR-085 limits, ADR-092 progress rows). `limit: null` is no cap: no bar and
 * no status. At 80 % the row warns; at the limit it is an error, because the next create or turn is
 * refused.
 */
export function progressOf(used: number, limit: number | null): Progress {
  if (limit === null) return { ratio: null, percent: null, tone: "normal" };
  if (limit <= 0) return { ratio: 1, percent: 100, tone: used > 0 ? "error" : "normal" };
  const raw = used / limit;
  const tone: ProgressTone = raw >= 1 ? "error" : raw >= 0.8 ? "warning" : "normal";
  return { ratio: Math.min(1, Math.max(0, raw)), percent: Math.round(raw * 100), tone };
}

export type DayPart = "morning" | "afternoon" | "evening";

/** Which greeting fits a local hour: morning from 5, afternoon from 12, evening from 17. */
export function dayPart(hour: number): DayPart {
  if (hour >= 5 && hour < 12) return "morning";
  if (hour >= 12 && hour < 17) return "afternoon";
  return "evening";
}

/**
 * A stat card's number: grouped digits below 10 000, compact above ("12.4K"), always Latin digits
 * in English and the locale's own in Arabic, because the number is read, not parsed.
 */
export function formatStat(value: number, locale = "en"): string {
  if (Math.abs(value) < 10_000) return new Intl.NumberFormat(locale).format(value);
  return new Intl.NumberFormat(locale, { notation: "compact", maximumFractionDigits: 1 }).format(value);
}

/** Bytes as people read them on a usage row: "1.2 GB", "340 MB". */
export function formatBytes(bytes: number, locale = "en"): string {
  const units = ["byte", "kilobyte", "megabyte", "gigabyte", "terabyte"] as const;
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return new Intl.NumberFormat(locale, {
    style: "unit",
    unit: units[unit],
    // Arabic's short units are abbreviations few readers use (م.ب، غ.ب); its long names are the
    // common ones (ميغابايت، غيغابايت). Other languages keep the short form (MB, GB).
    unitDisplay: locale.startsWith("ar") ? "long" : "short",
    maximumFractionDigits: value < 10 && unit > 0 ? 1 : 0,
  }).format(value);
}
