import type { AutonomousNode } from "@wakeel/contracts";

/** A reasoning effort the model layer sends (ADR-058). */
export type Effort = "none" | "low" | "medium" | "high";

/** What the engine knows about an iteration before it calls the model. */
export interface EffortSignals {
  /** The model is answering from search or tool results it asked for in this turn. */
  afterData: boolean;
  /** How many messages the customer has sent in this conversation, the latest included. */
  inboundCount: number;
  /** The customer's latest message as text (a tapped button is its label). */
  latest: string;
}

/**
 * From this message on, the customer has usually said enough (name, field, goal) for the reply to be
 * a recommendation. The fast model stays out from here (ADR-068 as kept by ADR-072).
 */
const RECOMMEND_FROM_MESSAGE = 3;
/** A message this long carries several facts to weigh against each other. */
const LONG_MESSAGE_WORDS = 10;
/** Asking to compare, choose or be advised: Arabic, Egyptian and Gulf dialect, English. */
const ASKS_FOR_JUDGEMENT =
  /قارن|مقارن|الفرق|فرق بين|أفضل|افضل|الأحسن|احسن|أنسب|انسب|الأنسب|ترشح|رشح|ترشيح|انصح|تنصح|نصيحة|أبدأ|ابدأ|أختار|اختار|أيهما|ايهما|compare|differen|recommend|which|best|should i|suit/i;

/**
 * The reasoning effort for one iteration of an Autonomous Node (ADR-065, amended by ADR-072).
 *
 * A fixed setting is returned as written. `auto` thinks at `low` only where a reply needs judgement:
 * when it answers from data fetched in this turn, when the customer asks to compare or be advised, and
 * when a message carries many facts. Everything else, including the step that only writes a lookup,
 * runs without hidden reasoning, so the data arrives quickly; the step that answers from it thinks and
 * is told to check that it fits what the customer said (`prompt/build.ts`). It never asks for more
 * than `low`; a node that needs more sets it explicitly. Pure: no model call decides.
 */
export function effortFor(setting: AutonomousNode["reasoning"], signals: EffortSignals): Effort | undefined {
  if (setting !== "auto") return setting;
  if (signals.afterData) return "low";
  if (ASKS_FOR_JUDGEMENT.test(signals.latest)) return "low";
  const words = signals.latest.trim().split(/\s+/).filter(Boolean).length;
  return words >= LONG_MESSAGE_WORDS ? "low" : "none";
}

/**
 * Whether a call that needs no judgement may go to the node's fast model (ADR-068). Only early in
 * the conversation: from the third customer message a reply is usually a recommendation, which stays
 * on the node's model even when the step itself does not think (ADR-072).
 */
export function fastModelAllowed(signals: EffortSignals): boolean {
  return signals.inboundCount < RECOMMEND_FROM_MESSAGE;
}
