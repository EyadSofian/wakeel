/**
 * Model streams with realistic timing, for measuring and testing how reply text travels to the
 * screen (ADR-091). Deterministic: the same seed gives the same chunks at the same times, so a
 * before/after comparison feeds both sides exactly the same stream.
 *
 * Chunk sizes follow BPE tokenisers roughly: a token is a leading space plus a few characters, so
 * an English token carries about four characters and an Arabic one about three. Two cadences:
 *
 * - `steady`: one token every 1000 / `tokensPerSecond` ms with ±40 % jitter;
 * - `clumpy`: the same, but the network holds tokens back now and then and hands them over in one
 *   read, which is what a provider stream through TLS and proxies looks like from the worker.
 */

export interface TimedChunk {
  /** Milliseconds after the model's first token. */
  atMs: number;
  text: string;
}

export interface ModelStreamOptions {
  seed?: number;
  tokensPerSecond?: number;
  cadence?: "steady" | "clumpy";
}

/** A Mulberry32 generator: small, fast and good enough for jitter. */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const ARABIC = /[؀-ۿ]/u;

/** Cuts text into token-sized pieces: whitespace stays attached to the start of the next piece. */
export function tokenise(text: string, random: () => number): string[] {
  const out: string[] = [];
  const chars = [...text];
  let i = 0;
  while (i < chars.length) {
    let piece = "";
    while (i < chars.length && /\s/u.test(chars[i] as string)) piece += chars[i++];
    const arabic = ARABIC.test(chars[i] ?? "");
    const size = (arabic ? 2 : 3) + Math.floor(random() * 3);
    let taken = 0;
    while (i < chars.length && taken < size && !/\s/u.test(chars[i] as string)) {
      piece += chars[i++];
      taken++;
    }
    if (piece) out.push(piece);
  }
  return out;
}

/** The model's stream of `text`, timed per `options`. */
export function modelStream(text: string, options: ModelStreamOptions = {}): TimedChunk[] {
  const random = seededRandom(options.seed ?? 7);
  const every = 1000 / (options.tokensPerSecond ?? 60);
  const tokens = tokenise(text, random);
  const out: TimedChunk[] = [];
  let at = 0;
  let heldUntil = -1;
  for (const [n, token] of tokens.entries()) {
    if (n > 0) at += every * (0.6 + random() * 0.8);
    // Clumpy: about once a second the network stalls 120–320 ms; what was written meanwhile
    // arrives together when it resumes.
    if (options.cadence === "clumpy" && heldUntil < at && random() < every / 1000)
      heldUntil = at + 120 + random() * 200;
    out.push({ atMs: Math.round(Math.max(at, heldUntil)), text: token });
  }
  return out;
}

/**
 * Two replies of the kind Eyad tests with: a course answer in Arabic with English terms, numbers
 * and Markdown, and the same in English. About 1,100 characters each.
 */
export const STREAM_REPLIES = {
  arabic: [
    "أهلاً بيك! دورة **إدارة المشروعات الاحترافية PMP** مناسبة جداً لو عندك خبرة في إدارة المشاريع وعايز شهادة معتمدة دولياً.",
    "",
    "**تفاصيل الدورة:**",
    "- المدة: ٣٥ ساعة تدريبية على ٦ أسابيع، يومين في الأسبوع.",
    "- المحتوى: الـ Agile و الـ Predictive approaches، إدارة المخاطر، والـ stakeholders.",
    "- التطبيق: مشروع عملي كامل من الـ initiation لحد الـ closing.",
    "- الشهادة: بتأهلك لامتحان PMI مباشرة، ومعاها ٣٥ PDU.",
    "",
    "**المواعيد القادمة:**",
    "1. مجموعة صباحية تبدأ ١٥ يناير ٢٠٢٧ في القاهرة.",
    "2. مجموعة مسائية أونلاين تبدأ ٢٢ يناير ٢٠٢٧.",
    "",
    "السعر ١٢٬٥٠٠ جنيه، وفيه خصم ١٠٪ لو سجلت قبل نهاية الشهر. تقدر تقسط على ٣ شهور من غير فوايد.",
    "",
    "تحب أحجزلك مكان في المجموعة الصباحية ولا المسائية؟ ولو عندك أي سؤال عن الامتحان نفسه أنا موجود.",
  ].join("\n"),
  english: [
    "Good choice! The **Project Management Professional (PMP)** course suits you if you already manage projects and want an internationally recognised certificate.",
    "",
    "**Course details:**",
    "- Length: 35 training hours over 6 weeks, two evenings a week.",
    "- Content: Agile and predictive approaches, risk management, and working with stakeholders.",
    "- Practice: one complete project, from initiation to closing.",
    "- Certificate: qualifies you for the PMI exam directly, with 35 PDUs.",
    "",
    "**Upcoming groups:**",
    "1. A morning group starting 15 January 2027 in Cairo.",
    "2. An online evening group starting 22 January 2027.",
    "",
    "The price is EGP 12,500, with 10% off if you register before the end of the month. You can pay in three monthly instalments at no extra cost.",
    "",
    "Shall I book you a place in the morning group or the evening one? If you have questions about the exam itself, ask me.",
  ].join("\n"),
} as const;
