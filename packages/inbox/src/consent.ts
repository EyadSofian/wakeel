import { normalizeArabic } from "@wakeel/retrieval/arabic";

/**
 * Opt-out and opt-in words (ADR-113 §5). Only a message that is nothing but the keyword counts: a
 * customer writing "إلغاء الطلب" is cancelling an order, not leaving.
 */
const OPT_OUT = [
  "stop",
  "unsubscribe",
  "cancel",
  "end",
  "quit",
  "الغاء",
  "توقف",
  "ايقاف",
  "لا ترسل",
  "لا ترسلوا",
  "لا تراسلني",
];
const OPT_IN = ["start", "subscribe", "unstop", "اشتراك", "ابدأ", "ابدا"];

const clean = (text: string): string =>
  normalizeArabic(text)
    .toLowerCase()
    .replace(/[.!؟?،,\s]+/g, " ")
    .trim();

export function consentKeyword(body: string | null | undefined): "opt_out" | "opt_in" | null {
  if (body === null || body === undefined) return null;
  const word = clean(body);
  if (word === "") return null;
  if (OPT_OUT.some((k) => clean(k) === word)) return "opt_out";
  if (OPT_IN.some((k) => clean(k) === word)) return "opt_in";
  return null;
}
