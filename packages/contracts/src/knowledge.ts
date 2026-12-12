import { z } from "zod";
import { Passage } from "./card";
import { BotId, ChunkId, DocumentId, IsoDateTime, KbSourceId, KnowledgeBaseId, ModelRef } from "./common";
import { KbSourceConfig, KbSyncSchedule } from "./platform";
import { KbSettings, RetrievalRecord, SearchRequest } from "./retrieval";

export const NewKnowledgeBase = z.strictObject({
  name: z.string().trim().min(1).max(80),
  description: z.string().max(1000).optional(),
  embeddingModel: ModelRef,
  settings: KbSettings.optional(),
});
export const PatchKnowledgeBase = NewKnowledgeBase.omit({ embeddingModel: true }).partial();
export const KnowledgeSummary = NewKnowledgeBase.extend({
  id: KnowledgeBaseId,
  botId: BotId,
  description: z.string(),
  settings: KbSettings,
  revision: z.string(),
});
export type KnowledgeSummary = z.infer<typeof KnowledgeSummary>;
export const NewKnowledgeSource = z.strictObject({ source: KbSourceConfig, schedule: KbSyncSchedule.optional() });
/** Why a source or a document failed: a code from errors.ts and its title, never a provider's raw message. */
export const KnowledgeFailure = z.object({ code: z.string(), title: z.string() });
export type KnowledgeFailure = z.infer<typeof KnowledgeFailure>;
const count = z.number().int().nonnegative();
export const KnowledgeSourceSummary = z.object({
  id: KbSourceId,
  label: z.string(),
  kind: z.string(),
  status: z.string(),
  lastSyncedAt: IsoDateTime.nullable(),
  revision: z.string(),
  documents: count,
  ready: count,
  // Defaults keep a Studio that is newer than the API reading the older shape.
  /** Documents that failed a stage; without them a sync with failures looks stuck short of the total. */
  failed: count.default(0),
  /** Why syncing the source itself failed (the site blocked us, nothing found). */
  error: KnowledgeFailure.nullable().default(null),
  /** The most recent document failure, so the screen can say why without opening every document. */
  lastFailure: KnowledgeFailure.extend({ stage: z.string() }).nullable().default(null),
  stages: z.array(z.object({ stage: z.string(), done: count, running: count, failed: count.default(0) })),
});
export type KnowledgeSourceSummary = z.infer<typeof KnowledgeSourceSummary>;
export const KnowledgeDocumentSummary = z.object({
  id: DocumentId,
  title: z.string(),
  status: z.string(),
  language: z.string().nullable(),
  tokenCount: z.number().int().nonnegative(),
  quality: z.number().nullable(),
  error: KnowledgeFailure.nullable().default(null),
});
export type KnowledgeDocumentSummary = z.infer<typeof KnowledgeDocumentSummary>;
export const KnowledgeDocumentDetail = KnowledgeDocumentSummary.extend({ markdown: z.string().nullable() });
export const KnowledgeChunk = z.object({
  id: ChunkId,
  ordinal: z.number().int().nonnegative(),
  text: z.string(),
  headingPath: z.array(z.string()),
  /** ADR-087 §1: the model-written header, when the knowledge base uses them. */
  context: z.string().nullable().default(null),
});
export type KnowledgeChunk = z.infer<typeof KnowledgeChunk>;
export const TestKnowledgeSearch = SearchRequest.omit({ kbIds: true });
export const TestKnowledgeResult = z.object({ passages: z.array(Passage), trace: RetrievalRecord });
export type TestKnowledgeResult = z.infer<typeof TestKnowledgeResult>;
