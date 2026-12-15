/**
 * How long a demo (a trial, ADR-098) has left, and how much an extension adds.
 *
 * Pure, so the list, the workspace page and the extend dialog say the same thing for the same
 * clock, and the rules are tested without a browser.
 */

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** The api's limit for one extension: whole hours, at most 14 days (admin.ts `ExtendRequest`). */
export const MAX_EXTEND_HOURS = 14 * 24;

export type DemoLeft = { ended: true } | { ended: false; value: number; unit: "minute" | "hour" | "day" };

/**
 * What is left before `endsAt`. Rounded down, so "in 2 days" is never said of 47 hours, and never
 * zero: a demo with seconds left is "in 1 minute" until it has ended.
 */
export function demoLeft(endsAt: Date, now: Date): DemoLeft {
  const ms = endsAt.getTime() - now.getTime();
  if (ms <= 0) return { ended: true };
  if (ms < HOUR) return { ended: false, value: Math.max(1, Math.floor(ms / MINUTE)), unit: "minute" };
  // Under two days, hours read better than "in 1 day" for 25 to 47 hours.
  if (ms < 2 * DAY) return { ended: false, value: Math.floor(ms / HOUR), unit: "hour" };
  return { ended: false, value: Math.floor(ms / DAY), unit: "day" };
}

/** "in 3 days", "خلال 3 أيام": the locale's own words for the time left. */
export function formatDemoLeft(left: Extract<DemoLeft, { ended: false }>, locale: string): string {
  return new Intl.RelativeTimeFormat(locale, { numeric: "always" }).format(left.value, left.unit);
}

export type ExtendUnit = "hours" | "days";

/**
 * The hours an extension of `amount` `unit` adds, or undefined when the api would refuse it: not a
 * whole positive number, or more than one extension may add.
 */
export function extensionHours(amount: string, unit: ExtendUnit): number | undefined {
  if (!/^\d{1,4}$/.test(amount.trim())) return undefined;
  const hours = Number(amount) * (unit === "days" ? 24 : 1);
  return hours >= 1 && hours <= MAX_EXTEND_HOURS ? hours : undefined;
}

/** Where the demo will end after adding `hours` to its current end. */
export const extendedEnd = (endsAt: Date, hours: number): Date => new Date(endsAt.getTime() + hours * HOUR);
