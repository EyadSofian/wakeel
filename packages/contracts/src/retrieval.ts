import { z } from "zod";
import { ChunkId, DocumentId, HttpsUrl, IsoDateTime, Json, KbSourceId, KnowledgeBaseId, ModelRef } from "./common";
import type { BotMessagePayload } from "./message";
import { Citation } from "./message";

/** ADR-043: every populated filter applies to both retrieval legs. */
export const SearchFilters = z.strictObject({
  documentIds: z.array(DocumentId).min(1).max(200).optional(),
  sourceIds: z.array(KbSourceId).min(1).max(200).optional(),
  languages: z.array(z.string().min(1).max(35)).min(1).max(20).optional(),
  /** ADR-087 §4: documents carrying any of these tags. */
  tags: z.array(z.string().trim().min(1).max(100)).min(1).max(20).optional(),
  /** ADR-087 §4: documents changed at or after this time. */
  updatedAfter: IsoDateTime.optional(),
});
export type SearchFilters = z.infer<typeof SearchFilters>;

export const SearchRequest = z.strictObject({
  query: z.string().trim().min(1).max(8000),
  kbIds: z.array(KnowledgeBaseId).min(1).max(20),
  topK: z.number().int().min(1).max(20).default(5),
  filters: SearchFilters.optional(),
  /** ADR-087 §1: "neighbours" joins each passage with the chunks before and after it in its section; absent means "none". */
  expand: z.enum(["none", "neighbours"]).optional(),
});
export type SearchRequest = z.infer<typeof SearchRequest>;

/** Parsed on both reads and writes of knowledge_bases.settings. */
export const KbSettings = z.object({
  ocrModel: ModelRef.optional(),
  maxOcrPages: z.number().int().min(1).max(500).optional(),
  minScore: z.number().finite().optional(),
  /** ADR-087 §1: a model-written header per chunk (opt-in, Eyad 2026-12-12). */
  contextualHeaders: z.boolean().optional(),
  /** The model that writes the headers; the workspace's utility model when unset. */
  contextModel: ModelRef.optional(),
});
export type KbSettings = z.infer<typeof KbSettings>;

/** ADR-093 §1: what a page is about, from its JSON-LD `@type`. */
export const PageKind = z.enum(["course", "product", "event", "place", "service", "page"]);
export type PageKind = z.infer<typeof PageKind>;

/**
 * ADR-093 §1: what a crawled page says about itself, read at the parse stage and stored at
 * `kb_documents.meta.page`. Parsed on write and on read. Every field is optional: a page shows as a
 * card only when it has `url`, `title` and `image` (`isShowablePage`).
 */
export const PageMeta = z.object({
  url: z
    .url({ protocol: /^https?$/ })
    .max(2048)
    .optional(),
  title: z.string().min(1).max(300).optional(),
  description: z.string().min(1).max(300).optional(),
  /** https only: pictures load on https pages, so nothing else is kept (ADR-093 §5). */
  image: HttpsUrl.max(2048).optional(),
  imageAlt: z.string().min(1).max(300).optional(),
  kind: PageKind.default("page"),
  price: z
    .object({
      amount: z.string().min(1).max(40),
      currency: z
        .string()
        .regex(/^[A-Z]{3}$/)
        .optional(),
    })
    .optional(),
  /** ISO date (`YYYY-MM-DD`), from an event's or course instance's start. */
  startDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  siteName: z.string().min(1).max(120).optional(),
});
export type PageMeta = z.infer<typeof PageMeta>;

/** A page the agent may show as a card: it has somewhere to go, a name and a picture. */
export type ShowablePage = PageMeta & { url: string; title: string; image: string };
export const isShowablePage = (page: PageMeta | undefined | null): page is ShowablePage =>
  Boolean(page?.url && page.title && page.image);

/** `meta.page` of a stored document, or undefined when it is missing or no longer valid. */
export function pageFromMeta(meta: unknown): PageMeta | undefined {
  const raw = (meta as { page?: unknown } | null | undefined)?.page;
  if (raw === undefined || raw === null) return undefined;
  const parsed = PageMeta.safeParse(raw);
  return parsed.success ? parsed.data : undefined;
}

export const CitationSource = Citation.omit({ index: true });
export type CitationSource = z.infer<typeof CitationSource>;

/** Committed with the step and reset only when a new turn begins, so retries preserve citations. */
export const SearchCitations = z.object({
  next: z.number().int().positive().default(1),
  sources: z.record(z.string().regex(/^c[1-9]\d*$/), CitationSource).default({}),
});
export type SearchCitations = z.infer<typeof SearchCitations>;

/** Internal candidate row shared by the database adapter and pure retrieval pipeline. */
export const SearchCandidate = z.object({
  chunkId: ChunkId,
  documentId: DocumentId,
  kbId: KnowledgeBaseId,
  sourceId: KbSourceId,
  language: z.string().nullable(),
  title: z.string(),
  uri: z.string(),
  headingPath: z.array(z.string()),
  text: z.string(),
  score: z.number().finite(),
  meta: z.record(z.string(), Json).default({}),
  /** Position in its document (ADR-087 §1); absent from adapters that cannot expand. */
  ordinal: z.number().int().nonnegative().optional(),
  /** ADR-093 §2: the document's page metadata; a stored value that no longer parses is dropped. */
  page: PageMeta.nullish().catch(undefined),
});
export type SearchCandidate = z.infer<typeof SearchCandidate>;

const RankedCandidate = z.object({ chunkId: ChunkId, score: z.number().finite() });
export const SearchTrace = z.object({
  query: z.string(),
  queryNormalised: z.string(),
  kbIds: z.array(KnowledgeBaseId),
  dense: z.array(RankedCandidate),
  lexical: z.array(RankedCandidate),
  fused: z.array(RankedCandidate),
  reranked: z.array(RankedCandidate),
  returned: z.number().int().nonnegative(),
});
export type SearchTrace = z.infer<typeof SearchTrace>;
export const RetrievalRecord = SearchTrace.extend({
  startedAt: IsoDateTime,
  durationMs: z.number().nonnegative(),
  error: z.string().optional(),
  /** What ran the search (ADR-055); absent when the caller did not say. */
  trigger: z.enum(["auto", "tool", "card", "code"]).optional(),
});
export type RetrievalRecord = z.infer<typeof RetrievalRecord>;

/** Maps only registered labels, strips unknown labels, and numbers citations by first use. */
export function mapCitations(
  text: string,
  sources: Readonly<Record<string, CitationSource>>,
): { text: string; citations: z.infer<typeof Citation>[] } {
  const citations: z.infer<typeof Citation>[] = [];
  const seen = new Set<string>();
  const stripped = text.replace(/\s*\[\[(c\d+)\]\]/g, (_match, token: string) => {
    const source = sources[token];
    if (source && !seen.has(token)) {
      seen.add(token);
      citations.push({ ...source, index: citations.length + 1 });
    }
    return "";
  });
  return { text: stripped, citations };
}

/** Resolves outgoing text/caption citations at the persistence boundary, using the committed registry. */
export function mapPayloadCitations(payload: BotMessagePayload, sources: Readonly<Record<string, CitationSource>>) {
  if (payload.type === "text" || payload.type === "choice" || payload.type === "dropdown") {
    const mapped = mapCitations(payload.text, sources);
    return { payload: { ...payload, text: mapped.text }, citations: mapped.citations };
  }
  if (payload.type === "image" && payload.caption) {
    const mapped = mapCitations(payload.caption, sources);
    return { payload: { ...payload, caption: mapped.text }, citations: mapped.citations };
  }
  return { payload, citations: [] };
}
