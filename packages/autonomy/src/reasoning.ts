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
 * Greetings, thanks and goodbyes in Arabic (MSA, Egyptian, Gulf) and English, after `smallTalkForm`. A
 * message made only of these asks for nothing the bot must look up. "تمام", "ماشي" and "ok" are left
 * out on purpose: after "shall I show the prices?" they are a yes that needs a lookup.
 */
const SMALL_TALK_PHRASES = [
  "السلام عليكم ورحمه الله وبركاته",
  "السلام عليكم ورحمه الله",
  "السلام عليكم",
  "وعليكم السلام ورحمه الله وبركاته",
  "وعليكم السلام",
  "سلام عليكم",
  "صباح الخير",
  "صباح النور",
  "مساء الخير",
  "مساء النور",
  "اهلا وسهلا",
  "اهلا بيك",
  "اهلين",
  "اهلا",
  "مرحبا",
  "مرحبتين",
  "هلا والله",
  "هلا",
  "هاي",
  "ازيك",
  "ازيكم",
  "عامل ايه",
  "عاملين ايه",
  "كيفك",
  "كيف حالك",
  "شلونك",
  "الحمد لله",
  "شكرا جزيلا",
  "شكرا",
  "متشكر",
  "متشكرين",
  "تسلم",
  "تسلمي",
  "يعطيك العافيه",
  "جزاك الله خير",
  "الله يسلمك",
  "مع السلامه",
  "باي",
  "good morning",
  "good evening",
  "thank you",
  "thanks",
  "hello",
  "hey",
  "hi",
  "bye",
].sort((a, b) => b.length - a.length);

/** Words that only strengthen a greeting or thanks. */
const INTENSIFIERS = new Set(["جدا", "اوي", "قوي", "كتير", "خالص", "بجد", "والله", "very", "much", "so"]);

/** Lower case, no diacritics, tatweel, punctuation or emoji, one alef/yaa/taa marbuta form, single spaces. */
function smallTalkForm(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFKC")
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
    .replace(/[أإآ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * True when the customer's message is only small talk: greetings, thanks, goodbye, or "my name is
 * …" (ADR-073). Anything else, a question, a course, a price, a field or a country, may need data the
 * fast model would invent (production, 2026-12-01: it listed a track's courses and promised prices
 * without looking anything up).
 */
export function isSmallTalk(latest: string): boolean {
  let rest = ` ${smallTalkForm(latest)} `;
  if (rest.trim() === "") return false;
  for (const phrase of SMALL_TALK_PHRASES) rest = rest.split(` ${phrase} `).join(" ");
  // A repeated phrase ("شكرا شكرا") leaves the second copy after one pass.
  for (const phrase of SMALL_TALK_PHRASES) rest = rest.split(` ${phrase} `).join(" ");
  // Warmth around them ("متشكر جدا يا ماجد") adds nothing to ask for.
  rest = ` ${rest.trim()} `.replace(/ يا \S+ /g, " ");
  const words = rest
    .trim()
    .split(" ")
    .filter((w) => w !== "" && !INTENSIFIERS.has(w));
  if (words.length === 0) return true;
  // "اسمي أحمد", "انا اسمي محمد علي", "my name is Sara".
  const named = /^(?:(?:انا|و)\s)?اسمي\s|^my name is\s/.test(rest.trim());
  return named && words.length <= 4;
}

/**
 * Whether a call that needs no judgement may go to the node's fast model (ADR-068). Only early in
 * the conversation (ADR-072), and only for small talk (ADR-073): the fast model never answers a message
 * that asks for something.
 */
export function fastModelAllowed(signals: EffortSignals): boolean {
  return signals.inboundCount < RECOMMEND_FROM_MESSAGE && isSmallTalk(signals.latest);
}
