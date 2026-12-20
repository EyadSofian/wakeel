import type { AgentSpec, BotMessagePayload } from "@wakeel/contracts";

/**
 * ADR-128 step 2: the customer confirms a write before it runs.
 *
 * The card is drawn here, from the builder's `confirmText` and the input the tool would receive,
 * never written by the model, so a prompt injection cannot change what the customer is asked. The
 * answer is read here too, by code: the choice the customer picked (buttons on WhatsApp, its label
 * as text elsewhere), its number in the numbered list, or a plain yes or no. Anything else is a new
 * message, and the action is left not run.
 */

export type ConfirmLanguage = "ar" | "en";

/** A paused call as the card shows it. */
export interface ConfirmCall {
  tool: string;
  args: Record<string, unknown>;
}

const COPY = {
  ar: { ask: "هل تؤكد هذا الطلب؟", confirm: "تأكيد", cancel: "إلغاء" },
  en: { ask: "Shall I go ahead with this?", confirm: "Confirm", cancel: "Cancel" },
} as const;

/** The option values; WhatsApp returns them as the button's id. */
export const CONFIRM_VALUE = "confirm";
export const CANCEL_VALUE = "cancel";

const ARABIC = /[\u0600-\u06FF]/;
const MAX_FIELDS = 6;
const MAX_VALUE = 80;

/** The card's language: the agent's, else the customer's latest words, else the builder's question. */
export function confirmLanguage(
  spec: Pick<AgentSpec, "language">,
  hints: readonly (string | undefined)[],
): ConfirmLanguage {
  if (spec.language === "ar" || spec.language === "en") return spec.language;
  for (const h of hints) if (h?.trim()) return ARABIC.test(h) ? "ar" : "en";
  return "ar";
}

const shown = (value: unknown): string | undefined => {
  if (typeof value === "string") return value.trim() ? value.replace(/\s+/g, " ").trim() : undefined;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return undefined;
};

/**
 * The card for the paused calls: the builder's question (or a plain one), each call's simple input
 * fields as "name: value" lines, and two choices. Values longer than a line are cut.
 */
export function confirmCard(
  spec: Pick<AgentSpec, "tools" | "language">,
  calls: readonly ConfirmCall[],
  language: ConfirmLanguage,
): BotMessagePayload {
  const copy = COPY[language];
  const asks: string[] = [];
  const lines: string[] = [];
  for (const call of calls) {
    const declared =
      spec.tools.find((t) => call.tool === t.name) ?? spec.tools.find((t) => call.tool.startsWith(`${t.name}_`));
    const ask = declared?.confirmText ?? copy.ask;
    if (!asks.includes(ask)) asks.push(ask);
    for (const [key, value] of Object.entries(call.args).slice(0, MAX_FIELDS)) {
      const text = shown(value);
      if (text === undefined) continue;
      lines.push(`• ${key}: ${text.length > MAX_VALUE ? `${text.slice(0, MAX_VALUE)}…` : text}`);
    }
  }
  const text = [asks.join("\n"), lines.join("\n")].filter(Boolean).join("\n\n");
  return {
    type: "choice",
    text,
    options: [
      { label: copy.confirm, value: CONFIRM_VALUE },
      { label: copy.cancel, value: CANCEL_VALUE },
    ],
  };
}

/** Lower case, no marks, no punctuation, one spelling of alef, yaa and taa marbuta, Western digits. */
function normalize(text: string): string {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
    .replace(/[أإآ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const YES = new Set(
  [
    "1",
    CONFIRM_VALUE,
    "yes",
    "y",
    "ok",
    "okay",
    "sure",
    "go ahead",
    "yes please",
    "تاكيد",
    "اكد",
    "اكيد",
    "نعم",
    "ايوه",
    "ايوا",
    "اه",
    "تمام",
    "موافق",
    "اوكي",
    "حاضر",
    "ماشي",
  ].map(normalize),
);
const NO = new Set(
  [
    "2",
    CANCEL_VALUE,
    "no",
    "n",
    "stop",
    "no thanks",
    "الغاء",
    "الغي",
    "لا",
    "لأ",
    "لا شكرا",
    "مش عايز",
    "مش موافق",
  ].map(normalize),
);

/**
 * The customer's whole message read as an answer to the card: `approve`, `reject`, or `undefined`
 * when it is anything else (a question, a change of mind with details), which goes to the agent as a
 * new message with the action left not run.
 */
export function confirmAnswer(text: string): "approve" | "reject" | undefined {
  const n = normalize(text);
  if (!n || n.length > 40) return undefined;
  if (YES.has(n)) return "approve";
  if (NO.has(n)) return "reject";
  return undefined;
}
