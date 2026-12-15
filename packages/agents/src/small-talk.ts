/**
 * ADR-110 §4: what decides whether a turn's first model call may go to the agent's fast model.
 * Moved unchanged from `packages/autonomy/src/reasoning.ts` (ADR-073's closed lists). `autonomy`
 * keeps its own copy until ADR-079 retires it, because it may depend only on `contracts`.
 */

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
