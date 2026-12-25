import { randomBytes } from "node:crypto";
import { newId } from "@wakeel/contracts";
import {
  createBot,
  createDatabase,
  createKnowledgeBase,
  createSource,
  createWorkspace,
  type Database,
  replaceChunks,
  searchCandidates,
  updateDocument,
  upsertDocument,
} from "@wakeel/db";
import { type StartedTestDatabase, startTestDatabase, superuserQuery } from "@wakeel/db/testing";
import { lexicalTokens } from "@wakeel/retrieval";
import { afterAll, beforeAll, expect, test } from "vitest";
import { lexicalProxy, productionInput } from "../../../packages/retrieval/evals/lexical-proxy";
import { realisticSet } from "../../../packages/retrieval/evals/realistic/index";

/**
 * ADR-138: the offline gate (`packages/retrieval/evals/lexical-proxy.ts`) stands in for the ranking
 * Postgres does. Until 2026-12-25 it scored with BM25 while production did not, so this runs the
 * real query over the same 200 questions and holds the two to the same scores.
 */
let database: StartedTestDatabase;
let db: Database;

beforeAll(async () => {
  database = await startTestDatabase();
  db = createDatabase({ url: database.urls.rw, maxConnections: 2 });
});
afterAll(async () => {
  await db?.close();
  await database?.stop();
});

test("the offline gate scores the realistic set as the live query does", async () => {
  const { chunks } = realisticSet();
  const proxy = lexicalProxy({ input: productionInput, followUp: "with-history", expand: false });
  const userId = newId("usr");
  await superuserQuery(database.urls, "insert into users (id,email,name) values ($1,$2,'Rank')", [
    userId,
    `${userId}@example.test`,
  ]);
  const { workspace } = await createWorkspace(db, {
    name: "Rank",
    slug: `rank-${randomBytes(4).toString("hex")}`,
    ownerUserId: userId,
  });
  const vector = Array.from({ length: 1024 }, (_, i) => (i === 0 ? 1 : 0));
  await db.withWorkspace(workspace.id, async (tx) => {
    const bot = await createBot(tx, { name: "Rank", slug: "rank", createdBy: userId });
    const kb = await createKnowledgeBase(tx, { botId: bot.id, name: "Rank", embeddingModel: "openai:fixture" });
    const source = await createSource(tx, { kbId: kb.id, kind: "text", config: {} });
    const pages = new Map<string, typeof chunks>();
    for (const c of chunks) pages.set(c.page.key, [...(pages.get(c.page.key) ?? []), c]);
    for (const [key, rows] of pages) {
      const doc = await upsertDocument(tx, { kbId: kb.id, sourceId: source.id, uri: key, title: key });
      await updateDocument(tx, doc.id, { status: "ready" });
      await replaceChunks(tx, {
        kbId: kb.id,
        documentId: doc.id,
        indexVersion: 1,
        rows: rows.map((c) => ({
          ordinal: c.ordinal,
          headingPath: c.headingPath,
          text: c.text,
          textNorm: c.text,
          lexTokens: lexicalTokens(productionInput(c)).join(" "),
          embedding: vector,
          tokenCount: 1,
          meta: {},
        })),
      });
    }
    expect(proxy.rows.length).toBe(170);
    for (const row of proxy.rows) {
      const { lexical } = await searchCandidates(tx, bot.id, {
        kbIds: [kb.id],
        vector,
        tokens: lexicalTokens(row.searched),
      });
      // Scores, not chunks: chunks that score the same may come back in either order.
      const live = lexical.slice(0, 5).map((c) => Number(c.score.toFixed(4)));
      expect(live, row.key).toEqual(row.scores.map((score) => Number(score.toFixed(4))));
    }
  });
});
