import { indexTokens, queryTokens } from "../src/arabic";
import { embeddingInput } from "../src/chunk";
import { type LabelledQuestion, type RealisticChunk, realisticSet } from "./realistic/index";
import { LOCALES, SLICES } from "./realistic/questions";

/**
 * The offline retrieval gate (ADR-087 §8). The model-backed suite needs provider keys and runs
 * nightly or by hand; this one needs nothing, runs in `pnpm check`, and measures the parts of the
 * pipeline we change most: what goes into the index (title, heading path, context), the lexical
 * leg with our Arabic normaliser, follow-up handling, and neighbour expansion. It is a proxy for
 * the lexical leg only. A change that helps here still has to hold on the model-backed suite.
 *
 * Scoring is the live query's own (ADR-138, `lexicalQuery` in packages/db): each word's `ts_rank`
 * times its rarity, over the same tokens the production index stores. The worker's
 * `search-ranking.test.ts` runs both over this set and holds them to the same scores.
 */

export interface ProxyOptions {
  /** What is indexed per chunk: the production input, or the input with the document title. */
  input: (chunk: RealisticChunk) => string;
  /** How a follow-up is searched: as asked, or with the conversation's opener. */
  followUp: "as-asked" | "with-history";
  /** Neighbour expansion: a returned chunk brings its ±1 neighbours in the same section. */
  expand: boolean;
}

export interface ProxyRow {
  key: string;
  /** The text searched: the question, with its conversation's opener when asked for. */
  searched: string;
  slice: LabelledQuestion["slice"];
  locale: LabelledQuestion["locale"];
  relevant: readonly string[];
  /** The chunk keys the top five passages put in front of the model. */
  covered: readonly string[];
  /** The scores of the best five, on Postgres's scale. */
  scores: readonly number[];
  firstHit: number;
}

/** Postgres's `ts_rank` for one word found `count` times: repeats add less and less, up to 0.1. */
const tsRank = (count: number) => {
  let sum = 0;
  for (let i = 1; i <= count; i++) sum += 1 / (i * i);
  return (0.1 * sum) / (Math.PI ** 2 / 6);
};

/** Builds an in-memory index over the realistic chunks. */
function index(chunks: readonly RealisticChunk[], input: ProxyOptions["input"]) {
  const docs = chunks.map((c) => {
    const tf = new Map<string, number>();
    for (const t of indexTokens(input(c))) tf.set(t, (tf.get(t) ?? 0) + 1);
    return { chunk: c, tf };
  });
  const df = new Map<string, number>();
  for (const d of docs) for (const t of d.tf.keys()) df.set(t, (df.get(t) ?? 0) + 1);
  const n = docs.length;
  return (query: string): { chunk: RealisticChunk; score: number }[] => {
    const terms = [...new Set(queryTokens(query))];
    return docs
      .map((d) => {
        let score = 0;
        for (const t of terms) {
          const f = d.tf.get(t);
          if (!f) continue;
          const held = df.get(t) ?? 0;
          score += tsRank(f) * Math.log(1 + (n - held + 0.5) / (held + 0.5));
        }
        return { chunk: d.chunk, score };
      })
      .filter((r) => r.score > 0)
      .sort((a, b) => b.score - a.score || (a.chunk.key < b.chunk.key ? -1 : 1));
  };
}

const samePath = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x, i) => x === b[i]);

/** Runs the realistic set through the proxy and reports recall@5 and MRR per slice and locale. */
export function lexicalProxy(options: ProxyOptions) {
  const set = realisticSet();
  const search = index(set.chunks, options.input);
  const byPage = new Map<string, RealisticChunk[]>();
  for (const c of set.chunks) byPage.set(c.page.key, [...(byPage.get(c.page.key) ?? []), c]);
  const rows: ProxyRow[] = [];
  for (const q of set.questions) {
    if (!q.relevant.length) continue;
    const query = options.followUp === "with-history" && q.history ? `${q.history.user}\n${q.query}` : q.query;
    const ranked = search(query);
    const top = ranked.slice(0, 5);
    const covered = new Set<string>();
    for (const { chunk: c } of top) {
      covered.add(c.key);
      if (!options.expand) continue;
      for (const other of byPage.get(c.page.key) ?? [])
        if (Math.abs(other.ordinal - c.ordinal) === 1 && samePath(other.headingPath, c.headingPath))
          covered.add(other.key);
    }
    const firstHit = ranked.findIndex((r) => q.relevant.includes(r.chunk.key));
    rows.push({
      key: q.key,
      searched: query,
      slice: q.slice,
      locale: q.locale,
      relevant: q.relevant,
      covered: [...covered],
      scores: top.map((r) => r.score),
      firstHit,
    });
  }
  const score = (cases: readonly ProxyRow[]) => {
    const n = Math.max(1, cases.length);
    return {
      count: cases.length,
      // A question counts as recalled when any relevant chunk reaches the model: the answer is there.
      recallAt5: cases.filter((r) => r.relevant.some((k) => r.covered.includes(k))).length / n,
      mrr: cases.reduce((sum, r) => sum + (r.firstHit < 0 ? 0 : 1 / (r.firstHit + 1)), 0) / n,
    };
  };
  return {
    fixtureHash: set.fixtureHash,
    overall: score(rows),
    slices: SLICES.filter((s) => s !== "unanswerable").map((slice) => ({
      slice,
      ...score(rows.filter((r) => r.slice === slice)),
    })),
    locales: LOCALES.map((locale) => ({ locale, ...score(rows.filter((r) => r.locale === locale)) })),
    rows,
  };
}

/** Production's indexed text: the document title, heading path and chunk text (ADR-087 §1). */
export const productionInput = (c: RealisticChunk) => embeddingInput(c, c.page.title);

/** The indexed text before ADR-087: heading path and chunk text. Kept to report the change. */
export const legacyInput = (c: RealisticChunk) => embeddingInput(c);
