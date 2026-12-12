import { CreateFileResponse, FIRST_WEBSITE_CRAWL, TestKnowledgeResult } from "@wakeel/contracts";
import {
  failStage,
  getFile,
  replaceChunks,
  startStage,
  updateDocument,
  updateSource,
  updateWorkspace,
  upsertDocument,
} from "@wakeel/db";
import { afterAll, beforeAll, expect, test } from "vitest";
import { STUDIO, type Stack, signUp, startStack } from "./stack";

let stack: Stack;
const queued: { workspaceId: string; sourceId: string }[] = [];
const vector = [1, ...Array<number>(1023).fill(0)];
beforeAll(async () => {
  stack = await startStack({
    knowledge: {
      enqueueSync: async (job) => {
        queued.push(job);
      },
      llm: {
        embed: async (request) => ({
          model: request.model,
          embeddings: [vector],
          usage: { inputTokens: 1, outputTokens: 0, cachedInputTokens: 0, cacheWriteTokens: 0 },
        }),
        rerank: async (request) => request.documents.map((_, index) => ({ index, score: 0.9 })),
      },
    },
  });
});
afterAll(async () => {
  await stack?.stop();
});

test("knowledge bases are bot-scoped and reject stale writes", async () => {
  const owner = await signUp(stack.app);
  const other = await signUp(stack.app);
  const ws = (await owner.send("POST", "/v1/workspaces", { name: "Knowledge", slug: "knowledge" })).json().id;
  const bots = `/v1/workspaces/${ws}/bots`;
  const first = (await owner.send("POST", bots, { name: "الأول", slug: "first" })).json().id;
  const second = (await owner.send("POST", bots, { name: "الثاني", slug: "second" })).json().id;
  const base = `${bots}/${first}/knowledge-bases`;
  const result = await owner.send("POST", base, {
    name: "سياسة الاسترجاع",
    embeddingModel: "openai:text-embedding-3-large",
  });
  expect(result.statusCode, result.body).toBe(201);
  const item = result.json();
  const url = `${base}/${item.id}`;
  expect((await owner.get(`${bots}/${second}/knowledge-bases/${item.id}`)).statusCode).toBe(404);
  expect((await other.get(url)).statusCode).toBe(404);
  const patch = () =>
    stack.app.inject({
      method: "PATCH",
      url,
      payload: { name: "سياسة جديدة" },
      headers: {
        cookie: owner.cookie,
        origin: STUDIO,
        "x-csrf-token": owner.csrf,
        "if-match": String(result.headers["etag"]),
      },
    });
  expect((await patch()).statusCode).toBe(200);
  expect((await patch()).statusCode).toBe(409);
  expect((await owner.get(base)).json().data).toMatchObject([{ name: "سياسة جديدة" }]);
});

test("a write is committed before its response is sent", async () => {
  // The routes used to call reply.send inside the transaction, so a client could read the 201 and
  // send its next request before the row was committed. Under CI load the test above then got 404
  // on PATCH for a knowledge base it had just created (2026-11-16 and 2026-11-17).
  const owner = await signUp(stack.app);
  const ws = (await owner.send("POST", "/v1/workspaces", { name: "Commit", slug: "commit" })).json().id;
  const bots = `/v1/workspaces/${ws}/bots`;
  const bot = (await owner.send("POST", bots, { name: "المتجر", slug: "shop" })).json().id;
  const base = `${bots}/${bot}/knowledge-bases`;

  const original = stack.db.withWorkspace.bind(stack.db);
  let release = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let reachedGate = () => {};
  const reached = new Promise<void>((resolve) => {
    reachedGate = resolve;
  });
  let calls = 0;
  // Holds the route's own transaction (the request's second; the first is the membership check)
  // open after its work is done and before it commits.
  stack.db.withWorkspace = ((id, fn, config) =>
    original(
      id,
      async (tx) => {
        const value = await fn(tx);
        calls += 1;
        if (calls === 2) {
          reachedGate();
          await gate;
        }
        return value;
      },
      config,
    )) as typeof stack.db.withWorkspace;
  try {
    const pending = owner.send("POST", base, { name: "الشحن", embeddingModel: "openai:text-embedding-3-large" });
    let sent = false;
    void pending.then(() => {
      sent = true;
    });
    await reached;
    // Let anything already handed to Fastify reach the client. No timers: event-loop turns only.
    for (let i = 0; i < 20; i++) await new Promise((resolve) => setImmediate(resolve));
    expect(sent).toBe(false);
    release();
    expect((await pending).statusCode).toBe(201);
  } finally {
    stack.db.withWorkspace = original;
  }
});

test("a completed file attaches to its bot and search returns Arabic passages and stages", async () => {
  const member = await signUp(stack.app);
  const ws = (await member.send("POST", "/v1/workspaces", { name: "Arabic KB", slug: "arabic-kb" })).json()
    .id as string;
  const root = `/v1/workspaces/${ws}`;
  const botId = (await member.send("POST", `${root}/bots`, { name: "المتجر", slug: "shop" })).json().id as string;
  const bases = `${root}/bots/${botId}/knowledge-bases`;
  const kbId = (
    await member.send("POST", bases, { name: "الإرجاع", embeddingModel: "openai:text-embedding-3-large" })
  ).json().id as string;
  const url = `${bases}/${kbId}`;
  const text = "استرجاع رسوم الطلب ORD-12 خلال ١٤ يومًا";
  const body = new TextEncoder().encode(text);
  const { file } = CreateFileResponse.parse(
    (
      await member.send("POST", `${root}/files`, {
        name: "سياسة.txt",
        mime: "text/plain",
        size: body.length,
        purpose: "kb_source",
        botId,
      })
    ).json(),
  );
  const source = { kind: "file", fileId: file.id };
  expect((await member.send("POST", `${url}/sources`, { source })).statusCode).toBe(409);
  const f = await stack.db.withWorkspace(ws, (tx) => getFile(tx, file.id));
  await stack.objectStore.put(f.key, body, "text/plain");
  expect((await member.send("POST", `${root}/files/${file.id}/complete`)).statusCode).toBe(200);
  const created = await member.send("POST", `${url}/sources`, { source });
  expect(created.statusCode, created.body).toBe(201);
  const sourceId = created.json().id as string;
  expect(queued).toContainEqual({ workspaceId: ws, sourceId });
  await stack.db.withWorkspace(ws, async (tx) => {
    await updateWorkspace(tx, { settings: { rerankModel: "bge-reranker-v2-m3" } });
    const doc = await upsertDocument(tx, { kbId, sourceId, uri: "fixture", title: file.name });
    await updateDocument(tx, doc.id, { status: "ready", lang: "ar" });
    await replaceChunks(tx, {
      kbId,
      documentId: doc.id,
      indexVersion: 1,
      rows: [
        {
          ordinal: 0,
          text,
          textNorm: text,
          lexTokens: "استرجاع رسوم طلب ord 12 14 يوم",
          headingPath: ["الإرجاع"],
          embedding: vector,
          tokenCount: 8,
          meta: {},
        },
      ],
    });
  });
  const result = await member.send("POST", `${url}/test-search`, { query: "استرجاع رسوم ORD-12" });
  expect(result.statusCode, result.body).toBe(200);
  const data = TestKnowledgeResult.parse(result.json());
  expect(data.passages[0]?.text).toBe(text);
  expect(data.trace.reranked[0]?.chunkId).toBe(data.passages[0]?.chunkId);
  expect((await member.send("POST", `${url}/test-search`, { query: "استرجاع", kbIds: [kbId] })).statusCode).toBe(400);
});

test("vibe's website read is a valid crawl source, queued for the worker and listed with its counters", async () => {
  const owner = await signUp(stack.app);
  const ws = (await owner.send("POST", "/v1/workspaces", { name: "Vibe", slug: "vibe-site" })).json().id;
  const bot = (await owner.send("POST", `/v1/workspaces/${ws}/bots`, { name: "Vibe", slug: "vibe" })).json().id;
  const base = `/v1/workspaces/${ws}/bots/${bot}/knowledge-bases`;
  // The exact requests the vibe screen sends (apps/studio/src/agents/create.ts).
  const kb = await owner.send("POST", base, {
    name: "Company knowledge",
    embeddingModel: "openai:text-embedding-3-large",
  });
  expect(kb.statusCode, kb.body).toBe(201);
  const sources = `${base}/${kb.json().id}/sources`;
  const created = await owner.send("POST", sources, {
    source: { kind: "crawl", url: "https://engosoft.example/", ...FIRST_WEBSITE_CRAWL },
  });
  expect(created.statusCode, created.body).toBe(201);
  expect(queued).toContainEqual({ workspaceId: ws, sourceId: created.json().id });
  const listed = (await owner.get(`${sources}?limit=100`)).json().data;
  expect(listed).toEqual([
    expect.objectContaining({ kind: "crawl", label: "https://engosoft.example/", documents: 0, ready: 0 }),
  ]);
});

test("a source says how many documents failed and why, instead of stopping short of its total", async () => {
  const owner = await signUp(stack.app);
  const ws = (await owner.send("POST", "/v1/workspaces", { name: "Counts", slug: "kb-counts" })).json().id as string;
  const bot = (await owner.send("POST", `/v1/workspaces/${ws}/bots`, { name: "Counts", slug: "counts" })).json()
    .id as string;
  const base = `/v1/workspaces/${ws}/bots/${bot}/knowledge-bases`;
  const kbId = (
    await owner.send("POST", base, { name: "Site", embeddingModel: "openai:text-embedding-3-large" })
  ).json().id as string;
  const sources = `${base}/${kbId}/sources`;
  const created = await owner.send("POST", sources, {
    source: { kind: "crawl", url: "https://shop.example/", ...FIRST_WEBSITE_CRAWL },
  });
  expect(created.statusCode, created.body).toBe(201);
  const sourceId = created.json().id as string;
  const failedTitle = 'We could not read "صفحة"';
  await stack.db.withWorkspace(ws, async (tx) => {
    const ready = await upsertDocument(tx, { kbId, sourceId, uri: "https://shop.example/a" });
    await updateDocument(tx, ready.id, { status: "ready" });
    const broken = await upsertDocument(tx, { kbId, sourceId, uri: "https://shop.example/b" });
    await startStage(tx, { kbId, sourceId, documentId: broken.id, stage: "embed" });
    await failStage(tx, broken.id, "embed", { code: "document_parse_failed", title: failedTitle });
    await updateDocument(tx, broken.id, {
      status: "failed",
      meta: { error: { code: "document_parse_failed", title: failedTitle } },
    });
    // A record with a code we do not know is shown as the generic failure, never as stored.
    const odd = await upsertDocument(tx, { kbId, sourceId, uri: "https://shop.example/c" });
    await updateDocument(tx, odd.id, { status: "failed", meta: { error: { code: "made_up", title: "sk-secret" } } });
    await updateSource(tx, sourceId, { status: "ready" });
  });
  const [row] = (await owner.get(`${sources}?limit=10`)).json().data;
  expect(row).toMatchObject({
    id: sourceId,
    documents: 3,
    ready: 1,
    failed: 2,
    error: null,
    lastFailure: { code: "document_parse_failed", title: failedTitle, stage: "embed" },
  });
  expect(row.stages).toContainEqual({ stage: "embed", done: 0, running: 0, failed: 1 });
  const docs = (await owner.get(`${base}/${kbId}/documents?limit=10`)).json().data;
  expect(docs.map((d: { error: unknown }) => d.error)).toEqual(
    expect.arrayContaining([
      null,
      { code: "document_parse_failed", title: failedTitle },
      { code: "internal_error", title: "Ingestion failed" },
    ]),
  );
  expect(JSON.stringify(docs)).not.toContain("sk-secret");
});

test("one bot's knowledge stays its own: another bot or workspace cannot list, search, sync or attach to it", async () => {
  const owner = await signUp(stack.app);
  const stranger = await signUp(stack.app);
  const ws = (await owner.send("POST", "/v1/workspaces", { name: "Two bots", slug: "kb-two-bots" })).json()
    .id as string;
  const bots = `/v1/workspaces/${ws}/bots`;
  const first = (await owner.send("POST", bots, { name: "First", slug: "first-kb" })).json().id as string;
  const second = (await owner.send("POST", bots, { name: "Second", slug: "second-kb" })).json().id as string;
  const kbId = (
    await owner.send("POST", `${bots}/${first}/knowledge-bases`, {
      name: "Private",
      embeddingModel: "openai:text-embedding-3-large",
    })
  ).json().id as string;
  const sourceId = (
    await owner.send("POST", `${bots}/${first}/knowledge-bases/${kbId}/sources`, {
      source: { kind: "text", title: "Prices", text: "Course price 1000" },
    })
  ).json().id as string;
  // The first bot's knowledge base, addressed through the second bot.
  const viaSecond = `${bots}/${second}/knowledge-bases/${kbId}`;
  expect((await owner.get(`${bots}/${second}/knowledge-bases`)).json().data).toEqual([]);
  expect((await owner.get(`${viaSecond}/sources`)).statusCode).toBe(404);
  expect((await owner.get(`${viaSecond}/documents`)).statusCode).toBe(404);
  expect((await owner.send("POST", `${viaSecond}/test-search`, { query: "price" })).statusCode).toBe(404);
  expect((await owner.send("POST", `${viaSecond}/sources/${sourceId}/sync`)).statusCode).toBe(404);
  // A file uploaded for the first bot cannot become a source of the second bot's knowledge.
  const secondKb = (
    await owner.send("POST", `${bots}/${second}/knowledge-bases`, {
      name: "Own",
      embeddingModel: "openai:text-embedding-3-large",
    })
  ).json().id as string;
  const { file } = CreateFileResponse.parse(
    (
      await owner.send("POST", `/v1/workspaces/${ws}/files`, {
        name: "prices.txt",
        mime: "text/plain",
        size: 4,
        purpose: "kb_source",
        botId: first,
      })
    ).json(),
  );
  const attach = await owner.send("POST", `${bots}/${second}/knowledge-bases/${secondKb}/sources`, {
    source: { kind: "file", fileId: file.id },
  });
  expect(attach.statusCode).toBe(404);
  // Another workspace sees none of it.
  const url = `${bots}/${first}/knowledge-bases/${kbId}`;
  expect((await stranger.get(`${url}/sources`)).statusCode).toBe(404);
  expect((await stranger.send("POST", `${url}/test-search`, { query: "price" })).statusCode).toBe(404);
});
