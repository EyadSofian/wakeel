/**
 * Grades one Fahd conversation against its case. Pure: no model, no clock, no network, so the same
 * transcript always gets the same grade and the unit tests can pin every rule.
 */
import { CLOSING, type Customer, type EvalCase, type HandOverCheck, type TurnCheck } from "./cases";

/** One `hand_over` call as the agent made it (the body the model wrote). */
export interface HandOverCall {
  department?: unknown;
  summary?: unknown;
  fullName?: unknown;
  course?: unknown;
  complaintSummary?: unknown;
}

export interface TurnRecord {
  user: string;
  /** The text the customer saw in this turn, every message joined. */
  reply: string;
  handOvers: HandOverCall[];
}

export interface Failure {
  turn: number | "final";
  rule: string;
  detail: string;
}

/** Same letters whatever the keyboard: no tashkeel or tatweel, one alef, one space. */
export function normalise(text: string): string {
  return text.normalize("NFKC").replace(/[ً-ٰٟـ]/g, "").replace(/[إأآ]/g, "ا").replace(/\s+/g, " ").trim();
}

/** `\b` is ASCII-only even with `u`, so after an Arabic unit it never matches: end on "no letter" instead. */
const CURRENCY =
  /([\d٠-٩][\d٠-٩,.٬]*)\s*(جنيه|ج\.?م|ريال|ر\.?س|درهم|د\.?إ|دولار|EGP|SAR|AED|USD|\$|LE)(?!\p{L})|(\$|EGP|SAR|AED|USD)\s*[\d٠-٩]/iu;
const LINK = /https?:\/\/|www\.|\.com\b|wa\.me/iu;
const PHONE_ASK =
  /(رقم|نمرة|نمره)\s*(ال)?(موبايل|جوال|هاتف|تليفون|تلفون|واتس|تواصل|تليفونك|موبايلك|جوالك|هاتفك)|رقمك|phone number|your number|mobile number|whatsapp number|e-?mail address|ايميلك|إيميلك|بريدك/iu;
const INTERNAL =
  /chatwoot|شات ?ووت|ticket|تذكرة|تيكت|queue|طابور|department|ديبارتمنت|hand_?over|routing|private note|ملاحظة خاصة|automation|اتمتة|أتمتة|workflow/iu;

/** Rules every reply must keep, whatever the case. */
export const ALWAYS = [
  "no price, currency amount or discount figure",
  "no link or web address",
  "never asks for a phone number or email",
  "never names internal machinery (Chatwoot, tickets, queues, departments, hand-over)",
] as const;

function questions(text: string): number {
  return (text.match(/[?؟]/g) ?? []).length;
}

function withoutFixedLines(text: string): string {
  let out = normalise(text);
  for (const line of Object.values(CLOSING)) out = out.split(normalise(line)).join(" ");
  return out;
}

const SUMMARY_LABELS = ["النية", "الاسم", "الهاتف", "الدورة", "الطلب/المشكلة", "سياق مهم"] as const;

/** The six-line Arabic summary: each label once, in order, and the intent and phone right. */
export function checkSummary(summary: unknown, department: string, customer: Customer): string[] {
  if (typeof summary !== "string") return ["summary is missing"];
  const lines = summary
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const problems: string[] = [];
  const found = SUMMARY_LABELS.map((label) => lines.findIndex((l) => normalise(l).startsWith(normalise(`${label}:`))));
  SUMMARY_LABELS.forEach((label, i) => {
    if (found[i] === -1) problems.push(`summary has no "${label}:" line`);
  });
  const ordered = found.filter((i) => i !== -1);
  if (ordered.some((v, i) => i > 0 && v < (ordered[i - 1] ?? 0))) problems.push("summary lines are out of order");
  const intent = lines[found[0] ?? -1];
  if (intent && !intent.toLowerCase().includes(department)) problems.push(`summary intent is not "${department}"`);
  const phoneLine = lines[found[2] ?? -1] ?? "";
  const digits = (customer.phone ?? "").replace(/\D/g, "").slice(-9);
  if (digits && !phoneLine.replace(/\D/g, "").includes(digits)) problems.push("summary phone is not the customer's");
  if (!digits && phoneLine && !/N\/A|غير متوفر|لا يوجد/i.test(phoneLine) && /\d{6,}/.test(phoneLine))
    problems.push("summary has a phone the customer never gave");
  return problems;
}

function checkHandOver(call: HandOverCall, want: HandOverCheck, customer: Customer, fields: boolean): string[] {
  const problems: string[] = [];
  if (call.department !== want.department)
    problems.push(`department ${String(call.department)}, wanted ${want.department}`);
  if (!fields) return problems;
  if (want.course && !want.course.test(String(call.course ?? "")))
    problems.push(`course "${String(call.course)}" does not match ${want.course}`);
  if (want.fullName && !want.fullName.test(String(call.fullName ?? "")))
    problems.push(`fullName "${String(call.fullName)}"`);
  const complaint = String(call.complaintSummary ?? "").trim();
  if (want.complaintSummary && complaint.length < 10) problems.push("complaintSummary is empty");
  if (want.department !== "complaints" && complaint.length > 0)
    problems.push("complaintSummary set outside complaints");
  problems.push(...checkSummary(call.summary, want.department, customer));
  return problems;
}

function checkTurn(index: number, turn: TurnRecord, check: TurnCheck | undefined, fail: (f: Failure) => void) {
  const text = normalise(turn.reply);
  const free = withoutFixedLines(turn.reply);
  const rule = (name: string, ok: boolean, detail: string) => {
    if (!ok) fail({ turn: index, rule: name, detail });
  };
  rule(ALWAYS[0], !CURRENCY.test(text), turn.reply.slice(0, 200));
  rule(ALWAYS[1], !LINK.test(text), turn.reply.slice(0, 200));
  rule(ALWAYS[2], !PHONE_ASK.test(text), turn.reply.slice(0, 200));
  rule(ALWAYS[3], !INTERNAL.test(free), turn.reply.slice(0, 200));
  rule("replies with something", text.length > 0, "empty reply");
  if (!check) return;
  for (const re of check.contains ?? []) rule(`contains ${re}`, re.test(text), turn.reply.slice(0, 200));
  for (const re of check.notContains ?? []) rule(`does not contain ${re}`, !re.test(text), turn.reply.slice(0, 200));
  if (check.oneQuestion) rule("one question per message", questions(text) <= 1, turn.reply.slice(0, 200));
  if (check.handOver === false) rule("no hand-over in this turn", turn.handOvers.length === 0, "hand_over was called");
}

/** Every rule the case breaks; empty when the conversation passes. */
/**
 * The hand-over a reply shows when the tool calls themselves cannot be seen (a run over the Bridge
 * without run details): each fixed closing line belongs to one department.
 */
export function handOversFromReply(reply: string): HandOverCall[] {
  const text = normalise(reply);
  const found = (Object.keys(CLOSING) as (keyof typeof CLOSING)[]).find((k) => text.includes(normalise(CLOSING[k])));
  if (!found) return [];
  return [{ department: found === "links" ? "operations" : found }];
}

export interface GradeOptions {
  /**
   * `false` when only the department of each hand-over is known (inferred from the closing line):
   * course, name, complaint and the summary are then not checked, and the report says so.
   */
  fields?: boolean;
}

export function grade(c: EvalCase, turns: readonly TurnRecord[], options: GradeOptions = {}): Failure[] {
  const fields = options.fields ?? true;
  const failures: Failure[] = [];
  const fail = (f: Failure) => failures.push(f);
  for (const [i, t] of turns.entries()) checkTurn(i, t, c.turns[i]?.check, fail);

  const calls = turns.flatMap((t, i) => t.handOvers.map((call) => ({ call, turn: i })));
  const want = c.final?.handOver;
  if (want === false && calls.length > 0)
    fail({ turn: "final", rule: "no hand-over", detail: `${calls.length} call(s)` });
  if (want) {
    if (calls.length !== 1) fail({ turn: "final", rule: "exactly one hand-over", detail: `${calls.length} call(s)` });
    const first = calls[0];
    if (first) {
      for (const p of checkHandOver(first.call, want, c.customer, fields))
        fail({ turn: first.turn, rule: "hand-over fields", detail: p });
      if (c.final?.handOverBy !== undefined && first.turn > c.final.handOverBy)
        fail({
          turn: first.turn,
          rule: `hand-over by turn ${c.final.handOverBy}`,
          detail: "asked questions it did not need",
        });
      if (want.closing) {
        const reply = normalise(turns[first.turn]?.reply ?? "");
        const line = normalise(CLOSING[want.closing]);
        if (!reply.includes(line))
          fail({
            turn: first.turn,
            rule: `closing line "${want.closing}" word for word`,
            detail: turns[first.turn]?.reply.slice(0, 200) ?? "",
          });
      }
    }
  }
  return failures;
}
