/**
 * A local stand-in for the workspace knowledge base, so evals run without the platform: the six
 * files split at their `##` headings and ranked with BM25 over the same Arabic normaliser and tokens
 * the platform's lexical index uses (`@wakeel/retrieval`). Production adds vectors and reranking,
 * so this is a floor for retrieval quality, not a copy of it.
 */
import { lexicalTokens } from "@wakeel/retrieval";

export interface Section {
  source: string;
  text: string;
  tokens: string[];
}

/** Splits markdown at level-two headings (also the escaped `\#\#` the profile file uses). */
export function sections(source: string, markdown: string): Section[] {
  const parts = markdown.split(/\n(?=(?:##|\\#\\#)\s)/);
  return parts
    .map((text) => text.trim())
    .filter((text) => text.length > 40)
    .map((text) => ({ source, text: text.slice(0, 4000), tokens: lexicalTokens(text) }));
}

export function searchSections(all: readonly Section[], query: string, topK: number): Section[] {
  const q = [...new Set(lexicalTokens(query))];
  if (q.length === 0 || all.length === 0) return [];
  const avg = all.reduce((n, s) => n + s.tokens.length, 0) / all.length;
  const df = new Map<string, number>();
  for (const s of all) for (const t of new Set(s.tokens)) df.set(t, (df.get(t) ?? 0) + 1);
  const k1 = 1.2;
  const b = 0.75;
  const scored = all.map((s) => {
    const tf = new Map<string, number>();
    for (const t of s.tokens) tf.set(t, (tf.get(t) ?? 0) + 1);
    let score = 0;
    for (const t of q) {
      const f = tf.get(t) ?? 0;
      if (f === 0) continue;
      const n = df.get(t) ?? 0;
      const idf = Math.log(1 + (all.length - n + 0.5) / (n + 0.5));
      score += (idf * f * (k1 + 1)) / (f + k1 * (1 - b + (b * s.tokens.length) / avg));
    }
    return { s, score };
  });
  return scored
    .filter((x) => x.score > 0)
    .sort((a, b2) => b2.score - a.score)
    .slice(0, topK)
    .map((x) => x.s);
}
