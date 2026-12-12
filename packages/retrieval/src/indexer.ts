import { indexTokens, normalizeArabic } from "./arabic";
import { type Chunk, embeddingInput } from "./chunk";

/**
 * What the indexer writes per chunk (architecture §8.1 "Index", ADR-007 §2). `lexTokens` are our
 * normalised, light-stemmed tokens; the database only turns them into a tsvector with the `simple`
 * configuration, so Postgres never applies its own analysis and index and query cannot drift.
 */
export interface IndexRow {
  ordinal: number;
  headingPath: string[];
  text: string;
  textNorm: string;
  lexTokens: string;
  embedding: number[];
  tokenCount: number;
  meta: { kind: Chunk["kind"] };
  /** ADR-087 §1: the model-written context sentence, or null when the KB does not use them. */
  context: string | null;
}

/** The title and heading path are searchable too: a question naming the course or section should find its chunks. */
export function toIndexRows(chunks: Chunk[], embeddings: number[][], document: { title?: string } = {}): IndexRow[] {
  if (chunks.length !== embeddings.length) throw new Error("one embedding per chunk");
  return chunks.map((c, i) => ({
    ordinal: c.ordinal,
    headingPath: c.headingPath,
    text: c.text,
    textNorm: normalizeArabic(c.text),
    lexTokens: indexTokens(embeddingInput(c, document.title)).join(" "),
    embedding: embeddings[i] as number[],
    tokenCount: c.tokenCount,
    meta: { kind: c.kind },
    context: c.context?.trim() || null,
  }));
}
