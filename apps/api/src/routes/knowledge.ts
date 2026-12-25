import { createHash } from "node:crypto";
import { maskSecrets } from "@wakeel/agents";
import {
  AppError,
  BotId,
  ChunkId,
  type DatabaseEngine,
  DatabaseQueryError,
  DocumentId,
  ERRORS,
  KbSourceConfig,
  KbSourceId,
  KnowledgeBaseId,
  KnowledgeChunk,
  KnowledgeDocumentDetail,
  KnowledgeDocumentSummary,
  KnowledgeFailure,
  KnowledgeSourceSummary,
  KnowledgeSummary,
  NewKnowledgeBase,
  NewKnowledgeSource,
  PatchKnowledgeBase,
  PatchKnowledgeDocument,
  queryValues,
  type RetrievalRecord,
  TestKnowledgeResult,
  TestKnowledgeSearch,
} from "@wakeel/contracts";
import {
  createKnowledgeBase,
  createSource,
  deleteKnowledgeBase,
  deleteSource,
  getBot,
  getDocument,
  getFile,
  getIntegration,
  getKnowledgeBase,
  getSource,
  getVersion,
  type KbDocument,
  type KbSource,
  type KnowledgeBase,
  sql,
  type Tx,
  updateDocument,
  updateKnowledgeBase,
} from "@wakeel/db";
import { type LlmClient, registry } from "@wakeel/llm";
import { turnKnowledge } from "@wakeel/retrieval/service";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { requireMember, type StudioDeps } from "../studio";

export interface KnowledgeDeps {
  llm: Pick<LlmClient, "embed" | "rerank">;
  enqueueSync(job: { workspaceId: string; sourceId: string }): Promise<void>;
}

const params = z.object({
  botId: BotId,
  kbId: KnowledgeBaseId.optional(),
  sourceId: KbSourceId.optional(),
  documentId: DocumentId.optional(),
});
const queryPage = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  cursor: z.string().optional(),
});
const revision = (data: unknown) => `"${createHash("sha256").update(JSON.stringify(data)).digest("base64url")}"`;
const parseParams = (r: FastifyRequest) => {
  const result = params.safeParse(r.params);
  if (!result.success) throw new AppError("not_found");
  return result.data;
};
const required = (id: string | undefined) => {
  if (!id) throw new AppError("not_found");
  return id;
};
function match(request: FastifyRequest, current: string) {
  if (!request.headers["if-match"])
    throw new AppError("validation_failed", {}, { detail: "Send the current revision in If-Match." });
  if (request.headers["if-match"] !== current) throw new AppError("revision_conflict");
}
function page<T extends { id: string }>(items: T[], limit: number) {
  const data = items.slice(0, limit);
  return { data, nextCursor: items.length > limit ? (data.at(-1)?.id ?? null) : null };
}
function pagination(r: FastifyRequest, cursorType: z.ZodType<string>) {
  const { limit, cursor } = queryPage.parse(r.query);
  return { limit, cursor: cursor === undefined ? "" : cursorType.parse(cursor) };
}
const summary = (b: KnowledgeBase) =>
  KnowledgeSummary.parse({
    id: b.id,
    botId: b.botId,
    name: b.name,
    description: b.description,
    settings: b.settings,
    embeddingModel: b.embeddingModel,
    revision: revision([b.id, b.name, b.description, b.settings, b.updatedAt]),
  });
const documentSummary = (d: KbDocument) => {
  const quality = z.object({ quality: z.object({ score: z.number() }) }).safeParse(d.meta);
  const error = z.object({ error: KnowledgeFailure }).safeParse(d.meta);
  return KnowledgeDocumentSummary.parse({
    id: d.id,
    title: d.title,
    status: d.status,
    language: d.lang,
    tokenCount: d.tokenCount,
    quality: quality.success ? quality.data.quality.score : null,
    // Only a document that is failed now: a retry that succeeded leaves the old record in meta.
    error: d.status === "failed" && error.success ? failure(error.data.error) : null,
    tags: d.tags,
    accessGroups: d.accessGroups,
    version: d.currentVersion,
    managedBy: (d.meta as { sharepoint?: unknown }).sharepoint ? "sharepoint" : null,
    revision: documentRevision(d),
  });
};
const documentRevision = (d: KbDocument) => revision([d.id, d.tags, d.accessGroups, d.updatedAt]);
/**
 * A stored failure as the Studio may show it. Records are written from AppError (a catalogue title
 * with its parameters filled), so the title is ours; an unknown code becomes the generic failure,
 * and secrets are masked in case a parameter ever carried one.
 */
function failure(f: { code: string; title: string }): { code: string; title: string } {
  if (!(f.code in ERRORS)) return { code: "internal_error", title: "Ingestion failed" };
  return { code: f.code, title: maskSecrets(f.title).slice(0, 300) };
}
/** A sync has no one to fill a value, so the query must stand alone; a mistake is caught before saving. */
function lookupValuesMustBeNone(query: string, engine: DatabaseEngine): void {
  let names: string[];
  try {
    names = queryValues(query, engine);
  } catch (error) {
    if (error instanceof DatabaseQueryError)
      throw new AppError("database_query_refused", {}, { detail: error.message, cause: error });
    throw error;
  }
  if (names.length > 0)
    throw new AppError(
      "database_query_refused",
      {},
      { detail: `Remove :${names[0]}. A synced query runs without anyone to fill it.` },
    );
}
const sourceRevision = (s: KbSource) => revision([s.id, s.kind, s.config, s.schedule]);
async function sourceSummary(tx: Tx, s: KbSource) {
  const c = KbSourceConfig.parse({ kind: s.kind, ...(s.config as object) });
  const label =
    c.kind === "file"
      ? (await getFile(tx, c.fileId)).name
      : c.kind === "text"
        ? c.title
        : c.kind === "sharepoint"
          ? `${c.siteUrl} · ${c.library}${c.folder ? ` / ${c.folder}` : ""}`
          : c.kind === "database"
            ? c.name
            : c.url;
  const counts = await tx.execute(sql`select count(*)::int as documents,
    count(*) filter(where status='ready')::int as ready,
    count(*) filter(where status='failed')::int as failed from kb_documents where source_id=${s.id}`);
  const stages = await tx.execute(sql`select stage, count(*) filter(where status='done')::int as done,
    count(*) filter(where status='running')::int as running,
    count(*) filter(where status='failed')::int as failed
    from kb_ingestion_jobs where source_id=${s.id} group by stage order by stage`);
  const last = await tx.execute(sql`select j.stage, j.error from kb_ingestion_jobs j
    join kb_documents d on d.id = j.document_id and d.status = 'failed'
    where j.source_id=${s.id} and j.status='failed' and j.error is not null order by j.updated_at desc limit 1`);
  const lastError = KnowledgeFailure.safeParse(last.rows[0]?.["error"]);
  const sourceError = KnowledgeFailure.safeParse(s.error);
  return KnowledgeSourceSummary.parse({
    id: s.id,
    label,
    kind: c.kind,
    status: s.status,
    lastSyncedAt: s.lastSyncedAt?.toISOString() ?? null,
    revision: sourceRevision(s),
    ...counts.rows[0],
    error: s.status === "failed" && sourceError.success ? failure(sourceError.data) : null,
    lastFailure: lastError.success ? { ...failure(lastError.data), stage: String(last.rows[0]?.["stage"]) } : null,
    stages: stages.rows,
    fileId: c.kind === "file" ? c.fileId : null,
  });
}

export async function knowledgeRoutes(
  app: FastifyInstance,
  { studio, knowledge }: { studio: StudioDeps; knowledge?: KnowledgeDeps },
) {
  const root = "/v1/workspaces/:workspaceId/bots/:botId/knowledge-bases";
  const item = `${root}/:kbId`;
  async function scoped<T>(
    r: FastifyRequest,
    reply: FastifyReply,
    w: boolean,
    action: (tx: Tx, p: ReturnType<typeof parseParams>, ws: string) => Promise<T>,
  ) {
    const actor = await requireMember(studio, r, reply, w ? "bot.update" : "bot.read");
    const p = parseParams(r);
    return studio.db.withWorkspace(actor.workspaceId, async (tx) => {
      await getBot(tx, p.botId);
      return action(tx, p, actor.workspaceId);
    });
  }
  /**
   * A write, answered only once its transaction has committed. Sending from inside the transaction
   * let a client get 201 for a knowledge base and then 404 when it used the id at once, because the
   * row was not committed yet (flaky `knowledge.test.ts`, 2026-12-12).
   */
  async function write(
    r: FastifyRequest,
    reply: FastifyReply,
    action: (
      tx: Tx,
      p: ReturnType<typeof parseParams>,
      ws: string,
    ) => Promise<{ code: number; etag?: string; body?: unknown }>,
  ) {
    const out = await scoped(r, reply, true, action);
    if (out.etag) reply.header("etag", out.etag);
    return reply.code(out.code).send(out.body);
  }
  async function kb(tx: Tx, p: ReturnType<typeof parseParams>, lock = false) {
    const id = required(p.kbId);
    const found = await tx.execute(
      sql`select id from knowledge_bases where id=${id} and bot_id=${p.botId} ${lock ? sql`for update` : sql``}`,
    );
    if (!found.rows.length) throw new AppError("not_found");
    return getKnowledgeBase(tx, id);
  }
  async function source(tx: Tx, p: ReturnType<typeof parseParams>) {
    const b = await kb(tx, p);
    const s = await getSource(tx, required(p.sourceId));
    if (s.kbId !== b.id) throw new AppError("not_found");
    return s;
  }
  function queue() {
    if (!knowledge) throw new AppError("internal_error");
    return knowledge.enqueueSync;
  }

  app.get(root, (r, reply) =>
    scoped(r, reply, false, async (tx, p) => {
      const q = pagination(r, KnowledgeBaseId);
      const results = await tx.execute(sql`select id from knowledge_bases where bot_id=${p.botId} and id>${q.cursor}
      order by id limit ${q.limit + 1}`);
      return page(
        await Promise.all(
          results.rows.map(async (row) => summary(await getKnowledgeBase(tx, KnowledgeBaseId.parse(row["id"])))),
        ),
        q.limit,
      );
    }),
  );
  app.post(root, (r, reply) =>
    write(r, reply, async (tx, p) => {
      const body = NewKnowledgeBase.parse(r.body);
      const model = registry.get(body.embeddingModel.split(":").slice(1).join(":"));
      if (model.kind !== "embedding" || !body.embeddingModel.startsWith(`${model.provider}:`))
        throw new AppError("validation_failed");
      const b = summary(await createKnowledgeBase(tx, { ...body, botId: p.botId }));
      return { code: 201, etag: b.revision, body: b };
    }),
  );
  app.get(item, (r, reply) =>
    scoped(r, reply, false, async (tx, p) => {
      const b = summary(await kb(tx, p));
      return reply.header("etag", b.revision).send(b);
    }),
  );
  app.patch(item, (r, reply) =>
    write(r, reply, async (tx, p) => {
      const current = await kb(tx, p, true);
      match(r, summary(current).revision);
      const b = summary(await updateKnowledgeBase(tx, current.id, PatchKnowledgeBase.parse(r.body)));
      return { code: 200, etag: b.revision, body: b };
    }),
  );
  app.delete(item, (r, reply) =>
    write(r, reply, async (tx, p) => {
      await tx.execute(sql`select id from bots where id=${p.botId} for update`);
      const bot = await getBot(tx, p.botId);
      const current = await kb(tx, p, true);
      match(r, summary(current).revision);
      if (bot.publishedVersionId) {
        const { definition } = await getVersion(tx, bot.id, bot.publishedVersionId);
        const uses = definition.workflows.flatMap((w) =>
          w.nodes.flatMap((n) => {
            const refs = n.type === "autonomous" ? n.tools : "cards" in n ? n.cards : [];
            return refs.some((c) => c.type === "kb_search" && c.kbIds.includes(current.id))
              ? [`${w.name} / ${n.name}`]
              : [];
          }),
        );
        if (uses.length) throw new AppError("resource_in_use", { usages: uses.join(", ") });
      }
      await deleteKnowledgeBase(tx, current.id);
      return { code: 204 };
    }),
  );
  app.get(`${item}/sources`, (r, reply) =>
    scoped(r, reply, false, async (tx, p) => {
      const b = await kb(tx, p);
      const q = pagination(r, KbSourceId);
      const results = await tx.execute(
        sql`select id from kb_sources where kb_id=${b.id} and id>${q.cursor} order by id limit ${q.limit + 1}`,
      );
      return page(
        await Promise.all(
          results.rows.map(async (row) => sourceSummary(tx, await getSource(tx, KbSourceId.parse(row["id"])))),
        ),
        q.limit,
      );
    }),
  );
  app.post(`${item}/sources`, async (r, reply) => {
    const enqueue = queue();
    const ready = await scoped(r, reply, true, async (tx, p, workspaceId) => {
      const b = await kb(tx, p, true);
      const { source: config, schedule } = NewKnowledgeSource.parse(r.body);
      if (schedule && (config.kind === "file" || config.kind === "text")) throw new AppError("validation_failed");
      if (config.kind === "file") {
        const f = await getFile(tx, config.fileId);
        if (f.botId !== b.botId || f.purpose !== "kb_source") throw new AppError("not_found");
        if (f.status !== "ready") throw new AppError("upload_incomplete");
      }
      if (config.kind === "database") {
        const connection = await getIntegration(tx, config.connectionId);
        if (connection.provider !== "database" || !connection.settings.engine) throw new AppError("not_found");
        lookupValuesMustBeNone(config.query, connection.settings.engine);
      }
      const { kind, ...data } = config;
      const s = await createSource(tx, { kbId: b.id, kind, config: data, schedule: schedule ?? null });
      return { workspaceId, data: await sourceSummary(tx, s) };
    });
    await enqueue({ workspaceId: ready.workspaceId, sourceId: ready.data.id });
    return reply.code(201).header("etag", ready.data.revision).send(ready.data);
  });
  app.post(`${item}/sources/:sourceId/sync`, async (r, reply) => {
    const job = await scoped(r, reply, true, async (tx, p, workspaceId) => {
      const s = await source(tx, p);
      return { workspaceId, sourceId: s.id };
    });
    await queue()(job);
    return reply.code(202).send({ accepted: true });
  });
  app.delete(`${item}/sources/:sourceId`, (r, reply) =>
    write(r, reply, async (tx, p) => {
      await kb(tx, p, true);
      const s = await source(tx, p);
      match(r, sourceRevision(s));
      await deleteSource(tx, s.id);
      return { code: 204 };
    }),
  );
  app.get(`${item}/documents`, (r, reply) =>
    scoped(r, reply, false, async (tx, p) => {
      const b = await kb(tx, p);
      const q = pagination(r, DocumentId);
      const results = await tx.execute(
        sql`select id from kb_documents where kb_id=${b.id} and id>${q.cursor} order by id limit ${q.limit + 1}`,
      );
      return page(
        await Promise.all(
          results.rows.map(async (row) => documentSummary(await getDocument(tx, DocumentId.parse(row["id"])))),
        ),
        q.limit,
      );
    }),
  );
  async function document(tx: Tx, p: ReturnType<typeof parseParams>) {
    const b = await kb(tx, p);
    const doc = await getDocument(tx, required(p.documentId));
    if (doc.kbId !== b.id) throw new AppError("not_found");
    return { b, doc };
  }
  app.patch(`${item}/documents/:documentId`, (r, reply) =>
    write(r, reply, async (tx, p) => {
      const { doc } = await document(tx, p);
      match(r, documentRevision(doc));
      const patch = PatchKnowledgeDocument.parse(r.body ?? {});
      const unique = (list: string[] | undefined) => (list ? [...new Set(list)] : undefined);
      const tags = unique(patch.tags);
      const accessGroups = unique(patch.accessGroups);
      const updated = await updateDocument(tx, doc.id, {
        ...(tags ? { tags } : {}),
        ...(accessGroups ? { accessGroups } : {}),
      });
      const view = documentSummary(updated);
      return { code: 200, etag: view.revision, body: view };
    }),
  );
  app.get(`${item}/documents/:documentId`, async (r, reply) => {
    const { doc } = await scoped(r, reply, false, document);
    reply.header("etag", documentRevision(doc));
    return KnowledgeDocumentDetail.parse({
      ...documentSummary(doc),
      markdown: doc.parsedKey ? new TextDecoder().decode(await studio.objectStore.get(doc.parsedKey)) : null,
    });
  });
  app.get(`${item}/documents/:documentId/chunks`, (r, reply) =>
    scoped(r, reply, false, async (tx, p) => {
      const { b, doc } = await document(tx, p);
      const q = pagination(r, ChunkId);
      const result =
        await tx.execute(sql`select id, ordinal, text, heading_path as "headingPath", context from kb_chunks
      where document_id=${doc.id} and kb_id=${b.id} and index_version=${b.indexVersion}
      and (${q.cursor}='' or (ordinal,id) > (select ordinal,id from kb_chunks where id=${q.cursor} and document_id=${doc.id} and kb_id=${b.id} and index_version=${b.indexVersion}))
      order by ordinal,id limit ${q.limit + 1}`);
      return page(
        result.rows.map((row) => KnowledgeChunk.parse(row)),
        q.limit,
      );
    }),
  );
  app.post(`${item}/test-search`, async (r, reply) => {
    if (!knowledge) throw new AppError("model_not_configured");
    const { b, workspaceId } = await scoped(r, reply, false, async (tx, p, workspaceId) => ({
      b: await kb(tx, p),
      workspaceId,
    }));
    let trace: RetrievalRecord | undefined;
    const search = turnKnowledge(
      { db: studio.db, llm: knowledge.llm },
      { workspaceId, botId: b.botId, mode: "emulator" },
      (r) => {
        trace = r;
      },
    );
    const { passages } = await search.search({ ...TestKnowledgeSearch.parse(r.body), kbIds: [b.id] });
    return TestKnowledgeResult.parse({ passages, trace });
  });
}
