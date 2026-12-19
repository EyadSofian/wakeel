import { type Currency, MINOR_DIGITS } from "@wakeel/contracts/browser";
import type { MessageKey } from "../../i18n";

/** Pure helpers for the CRM screens, kept apart so they are testable. */

/** A minor-unit amount in the locale's own format, with the currency's real number of digits. */
export function formatMoney(amountMinor: number, currency: Currency, locale: string): string {
  const digits = MINOR_DIGITS[currency];
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency,
    minimumFractionDigits: amountMinor % 10 ** digits === 0 ? 0 : digits,
    maximumFractionDigits: digits,
  }).format(amountMinor / 10 ** digits);
}

/** The same amount in a short form for a stat tile ("EGP 143K"); the exact figure is on the board. */
export function formatMoneyShort(amountMinor: number, currency: Currency, locale: string): string {
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency,
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(amountMinor / 10 ** MINOR_DIGITS[currency]);
}

/** What a person typed ("1,250.5") as minor units, or null when it is not an amount for this currency. */
export function parseAmount(text: string, currency: Currency): number | null {
  const clean = text
    .trim()
    .replace(/,/g, "")
    .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));
  const digits = MINOR_DIGITS[currency];
  const match = new RegExp(`^(\\d{1,12})(?:\\.(\\d{1,${digits}}))?$`).exec(clean);
  if (!match) return null;
  return Number(match[1]) * 10 ** digits + Number((match[2] ?? "").padEnd(digits, "0"));
}

/** The text that edits an amount: no grouping, the currency's digits only when needed. */
export function amountText(amountMinor: number, currency: Currency): string {
  const digits = MINOR_DIGITS[currency];
  const whole = Math.trunc(amountMinor / 10 ** digits);
  const frac = String(amountMinor % 10 ** digits).padStart(digits, "0");
  return amountMinor % 10 ** digits === 0 ? String(whole) : `${whole}.${frac}`;
}

export const REQUIREMENT_LABEL: Record<string, MessageKey> = {
  value: "crm.requirement.value",
  expected_close: "crm.requirement.expectedClose",
  next_step: "crm.requirement.nextStep",
};

/** "Value, Next step" from the codes a refusal lists; a custom field shows its key. */
export function requirementNames(codes: string[], t: (key: MessageKey) => string): string {
  return codes.map((c) => (REQUIREMENT_LABEL[c] ? t(REQUIREMENT_LABEL[c]) : c.replace(/^field:/, ""))).join(", ");
}

export const TASK_TYPE_LABEL: Record<string, MessageKey> = {
  follow_up: "crm.taskType.followUp",
  call: "crm.taskType.call",
  whatsapp: "crm.taskType.whatsapp",
  email: "crm.taskType.email",
  meeting: "crm.taskType.meeting",
  proposal: "crm.taskType.proposal",
  other: "crm.taskType.other",
};

export const PRIORITY_LABEL: Record<string, MessageKey> = {
  low: "crm.priority.low",
  normal: "crm.priority.normal",
  high: "crm.priority.high",
  urgent: "crm.priority.urgent",
};

export const SOURCE_LABEL: Record<string, MessageKey> = {
  created: "crm.source.created",
  user: "crm.source.user",
  agent: "crm.source.agent",
  manager_override: "crm.source.override",
  reopen: "crm.source.reopen",
  pipeline_edit: "crm.source.pipelineEdit",
};

/** A date-time input's value ("2026-12-17T10:00", the member's local time) as an ISO instant. */
export const localToIso = (value: string): string | undefined => (value ? new Date(value).toISOString() : undefined);

/** An ISO instant as a date-time input's value in the member's local time. */
export function isoToLocal(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/**
 * The stage a deal moves to with the keyboard (Shift and an arrow on a focused card). `next` is the
 * stage after this one in the pipeline's order; the screen maps the arrow to it by reading direction.
 * Null at either end.
 */
export function neighbourStage<S extends { id: string }>(
  stages: readonly S[],
  stageId: string,
  dir: "next" | "previous",
): S | null {
  const at = stages.findIndex((s) => s.id === stageId);
  if (at < 0) return null;
  return stages[at + (dir === "next" ? 1 : -1)] ?? null;
}

/** Whole days a deal has been in its current stage: since its last stage change, else since it was made. */
export function daysInStage(deal: { createdAt: string; history: readonly { at: string }[] }, now: Date): number {
  const since = deal.history.at(-1)?.at ?? deal.createdAt;
  return Math.max(0, Math.floor((now.getTime() - new Date(since).getTime()) / 86_400_000));
}

/**
 * The board as it should look while moves are on their way to the server: each pending move shows
 * the deal in its new stage at once, and a refused move goes back by dropping it from `pending`.
 */
export function withPendingMoves<D extends { id: string; stageId: string }>(
  deals: readonly D[],
  pending: Readonly<Record<string, string>>,
): D[] {
  return deals.map((d) =>
    pending[d.id] && pending[d.id] !== d.stageId ? { ...d, stageId: pending[d.id] as string } : d,
  );
}
