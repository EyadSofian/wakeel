/**
 * The code card that shows accredited-certificate courses. The model chooses the courses and names
 * the exam each one prepares for; it leaves through the `showCertificates` exit with their codes,
 * and this card reads the catalogue table for everything else: the Arabic name, the duration, the
 * ways it is sold, the course page and its picture.
 *
 * Why: on 2026-11-30 Majed wrote the whole carousel itself, titles, picture URLs and page links, about
 * 400 output tokens and 8.5 s of the 21 s reply, and every link was model-written. With codes only,
 * the model writes a few dozen tokens and nothing on the card can be made up.
 */

import { courseImageUrl } from "./course-cards";
import { sandboxSource } from "./sandbox-source";

/** At most this many cards: a carousel longer than that is a catalogue, not a recommendation. */
export const MAX_CERTIFICATES = 5;

/** One chosen course as the exit carries it. */
export interface CertificateChoice {
  code: string;
  /** The exam it prepares for, as the documents name it (CMRP, LEED GA). */
  exam?: string;
}

/** The catalogue row fields this card reads (tools/pilot/engosoft/table.ts). */
export interface CertificateRow {
  code: unknown;
  nameAr: unknown;
  duration?: unknown;
  modes?: unknown;
  url: unknown;
}

type Card = {
  title: string;
  subtitle: string;
  imageUrl?: string;
  actions: { type: "url"; label: string; value: string }[];
};

/**
 * The messages for the chosen courses, in the order chosen: one card, or a carousel for several, and
 * a plain line naming any code the table does not have. `shown` lists the codes that got a card.
 * Self-contained: the picture rule comes in as `imageOf`, because a tsx build rewrites a call to an
 * imported function into a module reference the sandbox does not have.
 */
export function certificateCards(
  rows: readonly CertificateRow[],
  choices: readonly CertificateChoice[],
  imageOf: (pageUrl: string) => string | undefined = courseImageUrl,
): { messages: Record<string, unknown>[]; shown: string[] } {
  const byCode: Record<string, CertificateRow> = {};
  for (const r of rows) byCode[String(r.code)] = r;
  const clean = (v: unknown, max: number) =>
    String(v ?? "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, max);
  const cards: Card[] = [];
  const shown: string[] = [];
  const missing: string[] = [];
  for (const choice of choices) {
    if (shown.length === 5) break;
    const code = clean(choice.code, 20);
    if (!code || shown.includes(code)) continue;
    const row = byCode[code];
    if (!row) {
      missing.push(code);
      continue;
    }
    const lines: string[] = [];
    const exam = clean(choice.exam, 40);
    if (exam) lines.push("يؤهلك لاختبار: " + exam);
    const duration = clean(row.duration, 80);
    if (duration) lines.push("المدة: " + duration);
    const modes = clean(row.modes, 80);
    if (modes) lines.push("متاحة: " + modes);
    const url = String(row.url);
    const imageUrl = imageOf(url);
    cards.push({
      title: clean(row.nameAr, 120),
      subtitle: lines.join("\n").slice(0, 300),
      ...(imageUrl ? { imageUrl } : {}),
      actions: [{ type: "url", label: "صفحة الدورة", value: url }],
    });
    shown.push(code);
  }
  const messages: Record<string, unknown>[] = [];
  if (cards.length === 1) messages.push({ type: "card", ...cards[0] });
  else if (cards.length > 1) messages.push({ type: "carousel", items: cards });
  if (missing.length)
    messages.push({
      type: "text",
      format: "plain",
      text: "لم أجد في كتالوج إنجوسوفت دورة بالكود " + missing.join("، ") + ". اكتب لي اسم الشهادة وسأبحث عنها.",
    });
  if (!cards.length && !missing.length)
    messages.push({
      type: "text",
      format: "plain",
      text: "لم تصلني الدورات المقترحة. اكتب لي الشهادة التي تهمك وسأبحث عنها.",
    });
  return { messages, shown };
}

/** Kept as a string so the same functions run in the sandbox (no imports there) and in tests. */
export const CERTIFICATE_CARDS_SOURCE = `${sandboxSource("courseImageUrl", courseImageUrl)}
${sandboxSource("certificateCards", certificateCards)}
const data = (event.exit && event.exit.data) || {};
const choices = (Array.isArray(data.courses) ? data.courses : [])
  .filter((c) => c && typeof c === "object")
  .map((c) => ({ code: String(c.code ?? "").trim(), exam: typeof c.exam === "string" ? c.exam : undefined }))
  .filter((c) => c.code)
  .slice(0, ${MAX_CERTIFICATES * 2});
const codes = choices.map((c) => c.code);
const rows = codes.length ? await tables.courses.find({ where: { code: { in: codes } }, limit: 10 }) : [];
const out = certificateCards(rows, choices, courseImageUrl);
for (const message of out.messages) say(message);
conversation.lastCourseCodes = out.shown;`;

/** The exit the customer node leaves through to show the cards. */
export function showCertificatesExit(exitId: string) {
  return {
    id: exitId,
    name: "showCertificates",
    description:
      "Show accredited-certificate courses as cards: the platform renders each course's name, picture, duration, formats and page from the catalogue. Take it when the customer's goal is an accredited certificate, once you have chosen the courses for their field. Write your short advice (which to start with and why) as one text message before it. Never write course links, pictures or durations yourself, and never a carousel of courses.",
    schema: {
      type: "object",
      properties: {
        courses: {
          type: "array",
          // Exit schemas take a fixed keyword set (contracts json-schema.ts) without maxItems; the card
          // keeps the first five.
          description: `Two or three courses, at most ${MAX_CERTIFICATES}.`,
          items: {
            type: "object",
            properties: {
              code: { type: "string", description: 'The course code from the table or documents, e.g. "861".' },
              exam: { type: "string", description: "The exam it prepares for, as the documents name it, e.g. CMRP." },
            },
            required: ["code"],
          },
        },
      },
      required: ["courses"],
    },
  };
}
