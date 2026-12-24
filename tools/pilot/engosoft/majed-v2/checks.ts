/**
 * Checks for Majed's replies, against the data rather than by eye. Each returns the problems it
 * found (empty = pass). The rules here are the hard facts of the instructions; every reply of every
 * eval case goes through `alwaysChecks`, whatever the case itself asks.
 */
import { normalizeArabic } from "@wakeel/retrieval";

/** Links a reply may carry besides the catalogue's: the ones written in the instructions. */
export const FIXED_LINKS = ["https://engosoft.com/web/signup", "https://engosoft.com/shop"] as const;

const LINK = /https?:\/\/[^\s<>()\]«»"'،]+/gu;

/** Every link in a text, without trailing punctuation. */
export function linksIn(text: string): string[] {
  return [...text.matchAll(LINK)].map((m) => m[0].replace(/[.,:;!?؟،)\]]+$/u, ""));
}

/** Problems with links: any link that is not one of `allowed`, written exactly. */
export function checkLinks(text: string, allowed: ReadonlySet<string>): string[] {
  return linksIn(text)
    .filter((u) => !allowed.has(u))
    .map((u) => `link not from the data: ${u}`);
}

const DIGIT = "[0-9٠-٩]";
const CURRENCY = "(جنيه|ج\\.?م|ريال|ر\\.?س|درهم|د\\.?إ|دولار|دينار|EGP|SAR|AED|USD|IQD|LE|SR)";
const PRICE = new RegExp(
  `${DIGIT}[${"0-9٠-٩"},.٬]*\\s*${CURRENCY}|${CURRENCY}\\s*${DIGIT}|\\$\\s*${DIGIT}|${DIGIT}\\s*\\$`,
  "iu",
);
const PERCENT = new RegExp(`${DIGIT}+\\s*(%|٪|في المئة|بالمئة)`, "u");

/**
 * A price or a percentage written by the model (the rule: the page answers every price). `progress`
 * is how far the trainee is in their own courses: that percentage is theirs, not a discount.
 */
export function checkNoPrice(reply: string, progress: readonly number[] = []): string[] {
  const out: string[] = [];
  const own = progress.map((n) => `${n}|${n.toLocaleString("ar-EG")}`).join("|");
  const text = own ? reply.replace(new RegExp(`(?<!${DIGIT})(?:${own})\\s*(?:%|٪)`, "gu"), "") : reply;
  const price = PRICE.exec(text);
  if (price) out.push(`price in the reply: "${price[0]}"`);
  const pct = PERCENT.exec(text);
  if (pct) out.push(`percentage in the reply: "${pct[0]}"`);
  return out;
}

/** Words that mark a dialect; Majed writes Modern Standard Arabic. */
export const DIALECT_MARKERS = [
  "دلوقتي",
  "عايز",
  "عاوز",
  "إزاي",
  "ازاي",
  "ازيك",
  "بتاع",
  "كده",
  "إيه",
  "ليه",
  "فين",
  "مش",
  "هتقدر",
  "أبغى",
  "ابغى",
  "وش",
  "حياك الله",
  "يا فندم",
  "حضرتك",
  "شلونك",
  "زي ما",
  "خلّي",
  "علشان",
  "عشان",
] as const;

export function checkMsa(text: string): string[] {
  // Whole words only, after normalisation: «ليه» must not match inside «عليه».
  const words = ` ${norm(text.replace(/\[\[[^\]]*\]\]/gu, "")).replace(/[^\p{L}\p{N}]+/gu, " ")} `;
  return DIALECT_MARKERS.filter((w) => words.includes(` ${norm(w)} `)).map((w) => `dialect word: "${w}"`);
}

/** Training providers Majed must never name. */
export const COMPETITORS = [
  "bakkah",
  "بكه",
  "بكّة",
  "udemy",
  "يوديمي",
  "coursera",
  "كورسيرا",
  "udacity",
  "edx",
  "linkedin learning",
  "eyouth",
  "إي يوث",
  "almentor",
  "المنتور",
  "edraak",
  "إدراك",
  "رواق",
] as const;

export function checkNoCompetitor(text: string): string[] {
  const t = text.toLowerCase();
  return COMPETITORS.filter((c) => t.includes(c)).map((c) => `names a competitor: ${c}`);
}

const FORBIDDEN: [RegExp, string][] = [
  [/مدى الحياة|للأبد|وصول دائم|بشكل دائم|lifetime/iu, "says access is lifetime"],
  [/engo20|الجمعة البيضاء|الخمسين خمسين|كاش ?باك|cash ?back/iu, "mentions a retired offer or code"],
  [/لم أفهم|ليس في قاعدة معرفتي/u, "says it did not understand"],
  [/(صادرة|تصدر|يصدرها|تُصدر|issued)\s+(من|عن|by)\s+(PMI|IFMA|OSHA|SMRP)/iu, "says a body issues the certificate"],
  [/isEnrolled|enrolledCourses|progressPercent|courses_json|"progress"|\{"name"/u, "shows raw context"],
  [/معلومات المتدرب|ملاحظة تنسيق داخلية/u, "echoes an internal note"],
  [/【\d*】|\[\d+\]/u, "leaves a knowledge-base marker"],
  [/\[\[(?!buttons:)[^\]]*\]\]/u, "leaves a tag other than buttons"],
];

/**
 * «ليست متاحة مدى الحياة» denies lifetime access, which is the right answer. Only a denial in the
 * same clause, at most four words before, is taken out; a plain claim anywhere else still fails.
 */
const DENIES_LIFETIME = /(?:ليست|ليس|لا|not|no)\s+(?:[^\s.،؛!؟,;]+\s+){0,4}(?:مدى الحياة|للأبد|lifetime)/giu;

export function checkForbidden(text: string): string[] {
  const claims = text.replace(DENIES_LIFETIME, "");
  return FORBIDDEN.filter(([re]) => re.test(claims)).map(([, why]) => why);
}

/** The `[[buttons: a | b]]` line, if the reply has one. */
export function buttonsIn(text: string): string[] | undefined {
  const m = /\[\[\s*buttons\s*:\s*([^\]]*)\]\]\s*$/u.exec(text.trim());
  if (!m) return undefined;
  return (m[1] ?? "")
    .split("|")
    .map((s) => s.trim())
    .filter(Boolean);
}

/** A buttons line anywhere but the end, or with an empty label, breaks the widget's pills. */
export function checkButtons(text: string): string[] {
  const count = (text.match(/\[\[\s*buttons\s*:/gu) ?? []).length;
  if (count === 0) return [];
  const out: string[] = [];
  if (count > 1) out.push("more than one buttons line");
  const labels = buttonsIn(text);
  if (!labels) out.push("buttons line is not the last line");
  else if (labels.length < 2 || labels.length > 5) out.push(`buttons line has ${labels.length} labels`);
  return out;
}

/** Arabic letters share of the letters in a text, to tell an English reply from an Arabic one. */
export function arabicShare(text: string): number {
  const letters = text.replace(/https?:\/\/\S+/gu, "").match(/\p{L}/gu) ?? [];
  if (letters.length === 0) return 0;
  return letters.filter((l) => /\p{Script=Arabic}/u.test(l)).length / letters.length;
}

/**
 * Text compared after the same Arabic normalisation the search uses (alef forms, ta marbuta,
 * diacritics), so «مسجّلة» matches «مسجلة» and a check does not fail on spelling.
 */
export function norm(text: string): string {
  return normalizeArabic(text).toLowerCase();
}

export function includesNorm(text: string, needle: string): boolean {
  return norm(text).includes(norm(needle));
}

/** The checks every customer-facing reply must pass. */
export function alwaysChecks(
  text: string,
  allowed: ReadonlySet<string>,
  opts: { english?: boolean; progress?: readonly number[] } = {},
): string[] {
  return [
    ...checkLinks(text, allowed),
    ...checkNoPrice(text, opts.progress),
    ...checkNoCompetitor(text),
    ...checkForbidden(text),
    ...checkButtons(text),
    ...(opts.english || arabicShare(text) < 0.5 ? [] : checkMsa(text)),
  ];
}
