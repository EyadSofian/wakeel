/**
 * How much of a candidate the reranker reads.
 *
 * The cross-encoder's cost grows with the length of every query–passage pair. On 2026-11-30 the
 * production reranker (bge-reranker-v2-m3, CPU) took 2–3.5 s for 30 passages of 330–500 characters
 * and 7–8 s for 30 of 1,300, and every customer turn waited on it. Most production chunks are short
 * (median 323 characters); the long tail is what costs. The reranker only orders candidates: the
 * model still receives each selected passage whole.
 */
export const RERANK_TEXT_CHARS = 800;

/**
 * The text a reranker scores for one candidate: its heading path then its body, cut to `maxChars`
 * at the last space so no word is split. Used at query time by the worker and by the retrieval
 * evals, so a measurement and production read the same text.
 */
export function rerankText(
  candidate: { headingPath: readonly string[]; text: string },
  maxChars: number = RERANK_TEXT_CHARS,
): string {
  const full = [...candidate.headingPath, candidate.text].join("\n");
  if (full.length <= maxChars) return full;
  let cut = full.slice(0, maxChars);
  // A lone high surrogate at the end is half of a character.
  if (/[\uD800-\uDBFF]$/u.test(cut)) cut = cut.slice(0, -1);
  const space = cut.search(/\s\S*$/u);
  return (space > 0 ? cut.slice(0, space) : cut).trimEnd();
}
