/**
 * Decorative hero phrases: each question is wiped away by its answer as the rope sweeps across. The
 * page's real H1 is fixed in the hero's bottom bar. `tone` picks the full-bleed background.
 */
export type HeroTone = "orange" | "ink" | "turquoise" | "paper";

export interface Phrase {
  kind: "question" | "answer";
  tone: HeroTone;
  text: string;
  /** A part of `text` set in the accent colour of its tone. */
  accent?: string;
}

/** Owner review 2026-12-01: the phrases speak to what Wakeelk does for a business, in its words. */
export const heroPhrases: readonly Phrase[] = [
  { kind: "question", tone: "orange", text: "Customers waiting on WhatsApp?" },
  { kind: "answer", tone: "ink", text: "Your agent answers right away.", accent: "right away" },
  { kind: "question", tone: "paper", text: "Leads lost after hours?" },
  { kind: "answer", tone: "turquoise", text: "Qualify them, then hand off." },
  { kind: "question", tone: "ink", text: "Arabic questions, English docs?" },
  { kind: "answer", tone: "orange", text: "Answers from your own knowledge." },
  { kind: "question", tone: "turquoise", text: "Why did the bot say that?" },
  { kind: "answer", tone: "ink", text: "Trace every decision.", accent: "every decision" },
];
