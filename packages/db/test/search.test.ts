import { randomBytes } from "node:crypto";
import { newId } from "@wakeel/contracts";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, inject, test } from "vitest";
import {
  createBot,
  createDatabase,
  createKnowledgeBase,
  createSource,
  createWorkspace,
  type Database,
  replaceChunks,
  updateDocument,
  upsertDocument,
} from "../src/index";
import { resolveSearchBases, searchCandidates, searchNeighbours } from "../src/repos/search";

const urls = inject("db");
let db: Database;
let bare: pg.Client;
const vector = Array.from({ length: 1024 }, (_, i) => (i === 0 ? 1 : 0));

async function tenant() {
  const userId = newId("usr");
  await bare.query("insert into users (id,email,name) values ($1,$2,'Search')", [userId, `${userId}@example.test`]);
  const { workspace } = await createWorkspace(db, {
    name: "Search",
    slug: `search-${randomBytes(4).toString("hex")}`,
    ownerUserId: userId,
  });
  const data = await db.withWorkspace(workspace.id, async (tx) => {
    const bot = await createBot(tx, { name: "دليل", slug: "guide", createdBy: userId });
    const otherBot = await createBot(tx, { name: "آخر", slug: "other", createdBy: userId });
    const rows = [];
    for (const [i, botId] of [bot.id, bot.id, otherBot.id].entries()) {
      const kb = await createKnowledgeBase(tx, { botId, name: `KB ${i}`, embeddingModel: "openai:embedding-fixture" });
      const source = await createSource(tx, { kbId: kb.id, kind: "text", config: {} });
      const doc = await upsertDocument(tx, {
        kbId: kb.id,
        sourceId: source.id,
        uri: `https://example.test/${i}`,
        title: "الاسترجاع",
      });
      await updateDocument(tx, doc.id, { status: "ready", lang: i ? "en" : "ar" });
      for (const indexVersion of [1, 2])
        await replaceChunks(tx, {
          kbId: kb.id,
          documentId: doc.id,
          indexVersion,
          rows: [
            {
              ordinal: 0,
              headingPath: ["سياسة"],
              text: "الاسترجاع خلال ١٤ يوم",
              textNorm: "استرجاع 14 يوم",
              lexTokens: "استرجاع 14 يوم",
              embedding: vector,
              tokenCount: 5,
              meta: {},
            },
          ],
        });
      rows.push({ kb, source, doc });
    }
    return { bot, otherBot, rows };
  });
  return { workspace, ...data };
}
let a: Awaited<ReturnType<typeof tenant>>;
let b: Awaited<ReturnType<typeof tenant>>;
beforeAll(async () => {
  db = createDatabase({ url: urls.rw, maxConnections: 3 });
  bare = new pg.Client({ connectionString: urls.rw });
  await bare.connect();
  a = await tenant();
  b = await tenant();
});
afterAll(async () => {
  await bare?.end();
  await db?.close();
});

describe("hybrid candidates on real Postgres", () => {
  test("resolves all KBs under the bot and tenant boundary", async () => {
    const own = a.rows[0];
    if (!own) throw new Error("missing fixture");
    expect(await db.withWorkspace(a.workspace.id, (tx) => resolveSearchBases(tx, a.bot.id, [own.kb.id]))).toHaveLength(
      1,
    );
    await expect(
      db.withWorkspace(b.workspace.id, (tx) => resolveSearchBases(tx, b.bot.id, [own.kb.id])),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      db.withWorkspace(a.workspace.id, (tx) => resolveSearchBases(tx, a.otherBot.id, [own.kb.id])),
    ).rejects.toMatchObject({ code: "not_found" });
  });
  test("both legs exclude other KBs and inactive index versions", async () => {
    const own = a.rows[0];
    if (!own) throw new Error("missing fixture");
    const result = await db.withWorkspace(a.workspace.id, (tx) =>
      searchCandidates(tx, a.bot.id, { kbIds: [own.kb.id], vector, tokens: ["استرجاع"] }),
    );
    for (const leg of [result.dense, result.lexical]) {
      expect(leg).toHaveLength(1);
      expect(leg[0]).toMatchObject({
        kbId: own.kb.id,
        documentId: own.doc.id,
        sourceId: own.source.id,
        title: "الاسترجاع",
      });
    }
  });
  test("document, source and language filters constrain both legs", async () => {
    const own = a.rows[0];
    if (!own) throw new Error("missing fixture");
    const run = (filters: { languages?: string[]; documentIds?: string[]; sourceIds?: string[] }) =>
      db.withWorkspace(a.workspace.id, (tx) =>
        searchCandidates(tx, a.bot.id, { kbIds: [own.kb.id], vector, tokens: ["استرجاع"], filters }),
      );
    expect(
      (await run({ languages: ["ar"], documentIds: [own.doc.id], sourceIds: [own.source.id] })).lexical,
    ).toHaveLength(1);
    for (const filters of [{ languages: ["en"] }, { documentIds: [newId("doc")] }, { sourceIds: [newId("src")] }])
      expect(await run(filters)).toEqual({ dense: [], lexical: [] });
  });
  /**
   * The Engosoft pilot (2026-11-30): "مقارنة كورس Revit Architecture كورس AutoCAD المحتوى …" has nine
   * tokens; the lexical leg required every one in the same chunk and found nothing on every search.
   */
  test("a long question finds chunks holding any of its words, the one with more words first", async () => {
    const own = a.rows[0];
    if (!own) throw new Error("missing fixture");
    const run = (tokens: string[]) =>
      db.withWorkspace(a.workspace.id, (tx) => searchCandidates(tx, a.bot.id, { kbIds: [own.kb.id], vector, tokens }));
    const some = await run(["مقارن", "كورس", "revit", "استرجاع", "متطلب"]);
    expect(some.lexical).toHaveLength(1);
    expect(some.lexical[0]).toMatchObject({ documentId: own.doc.id });
    const more = await run(["استرجاع", "يوم", "revit"]);
    expect(more.lexical[0]?.score).toBeGreaterThan(some.lexical[0]?.score ?? 0);
    expect((await run(["revit", "autocad"])).lexical).toEqual([]);
  });

  test("tenant query text remains parameters and cannot broaden a search", async () => {
    const own = a.rows[0];
    if (!own) throw new Error("missing fixture");
    const result = await db.withWorkspace(b.workspace.id, (tx) =>
      searchCandidates(tx, b.bot.id, { kbIds: [own.kb.id], vector, tokens: ["') OR true --"] }),
    );
    expect(result).toEqual({ dense: [], lexical: [] });
  });

  test("ADR-087 §1: neighbours are the active version's ±1 chunks, inside the bot and tenant boundary", async () => {
    const own = a.rows[0];
    if (!own) throw new Error("missing fixture");
    const chunk = (ordinal: number, text: string) => ({
      ordinal,
      headingPath: ["الأسعار"],
      text,
      textNorm: text,
      lexTokens: text,
      embedding: vector,
      tokenCount: 3,
      meta: {},
    });
    const doc = await db.withWorkspace(a.workspace.id, async (tx) => {
      const d = await upsertDocument(tx, {
        kbId: own.kb.id,
        sourceId: own.source.id,
        uri: "https://example.test/revit",
        title: "ريفيت",
      });
      await updateDocument(tx, d.id, { status: "ready" });
      for (const indexVersion of [1, 2])
        await replaceChunks(tx, {
          kbId: own.kb.id,
          documentId: d.id,
          indexVersion,
          rows: [0, 1, 2, 3].map((o) => chunk(o, `v${indexVersion} جزء ${o}`)),
        });
      return d;
    });
    const refs = [{ documentId: doc.id, ordinal: 1 }];
    const found = await db.withWorkspace(a.workspace.id, (tx) => searchNeighbours(tx, a.bot.id, [own.kb.id], refs));
    expect(found.map((c) => [c.ordinal, c.text]).sort()).toEqual([
      [0, "v1 جزء 0"],
      [2, "v1 جزء 2"],
    ]);
    expect(found[0]).toMatchObject({ documentId: doc.id, kbId: own.kb.id, title: "ريفيت" });
    expect(
      await db.withWorkspace(a.workspace.id, (tx) => searchNeighbours(tx, a.otherBot.id, [own.kb.id], refs)),
    ).toEqual([]);
    expect(await db.withWorkspace(b.workspace.id, (tx) => searchNeighbours(tx, b.bot.id, [own.kb.id], refs))).toEqual(
      [],
    );
    expect(await db.withWorkspace(a.workspace.id, (tx) => searchNeighbours(tx, a.bot.id, [own.kb.id], []))).toEqual([]);
  });
});
