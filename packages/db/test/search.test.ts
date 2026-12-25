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
import { listDocumentVersions, recordDocumentVersion } from "../src/repos/kb";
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
  test("each hit carries its own document's page, and another tenant's page never appears (ADR-093)", async () => {
    const own = a.rows[0];
    const foreign = b.rows[0];
    if (!own || !foreign) throw new Error("missing fixture");
    const pageOf = (ws: string) => ({
      url: `https://${ws.slice(-6)}.example.test/p`,
      title: "صفحة",
      image: `https://${ws.slice(-6)}.example.test/p.jpg`,
    });
    await db.withWorkspace(a.workspace.id, (tx) =>
      updateDocument(tx, own.doc.id, { meta: { page: pageOf(a.workspace.id) } }),
    );
    await db.withWorkspace(b.workspace.id, (tx) =>
      updateDocument(tx, foreign.doc.id, { meta: { page: pageOf(b.workspace.id) } }),
    );
    const mine = await db.withWorkspace(a.workspace.id, (tx) =>
      searchCandidates(tx, a.bot.id, { kbIds: [own.kb.id, foreign.kb.id], vector, tokens: ["استرجاع"] }),
    );
    for (const leg of [mine.dense, mine.lexical]) {
      expect(leg.map((c) => c.documentId)).toEqual([own.doc.id]);
      expect(leg[0]?.page).toEqual({ ...pageOf(a.workspace.id), kind: "page" });
    }
    // A document whose stored page no longer parses is still found, without a page.
    await db.withWorkspace(a.workspace.id, (tx) =>
      updateDocument(tx, own.doc.id, { meta: { page: { image: "ftp://x" } } }),
    );
    const again = await db.withWorkspace(a.workspace.id, (tx) =>
      searchCandidates(tx, a.bot.id, { kbIds: [own.kb.id], vector, tokens: ["استرجاع"] }),
    );
    expect(again.dense[0]?.documentId).toBe(own.doc.id);
    expect(again.dense[0]?.page).toBeUndefined();
    await db.withWorkspace(a.workspace.id, (tx) => updateDocument(tx, own.doc.id, { meta: {} }));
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

  /** ADR-138: live ranking once counted "price" as much as the course's own name. */
  test("a word few chunks hold outranks one that most hold, however often it is repeated", async () => {
    const { lexical } = await db.withWorkspace(a.workspace.id, async (tx) => {
      const kb = await createKnowledgeBase(tx, { botId: a.bot.id, name: "أسعار", embeddingModel: "openai:fixture" });
      const source = await createSource(tx, { kbId: kb.id, kind: "text", config: {} });
      const chunks = ["سعر سعر سعر سعر سعر", "سعر revit", "سعر autocad سعر", "سعر عام", "حضور"];
      for (const [i, lexTokens] of chunks.entries()) {
        const doc = await upsertDocument(tx, { kbId: kb.id, sourceId: source.id, uri: `${i}`, title: `${i}` });
        await updateDocument(tx, doc.id, { status: "ready", tags: i === 1 ? ["one"] : [] });
        await replaceChunks(tx, {
          kbId: kb.id,
          documentId: doc.id,
          indexVersion: 1,
          rows: [
            {
              ordinal: 0,
              headingPath: [],
              text: lexTokens,
              textNorm: lexTokens,
              lexTokens,
              embedding: vector,
              tokenCount: 5,
              meta: {},
            },
          ],
        });
      }
      const search = (tokens: string[], filters?: { tags: string[] }) =>
        searchCandidates(tx, a.bot.id, { kbIds: [kb.id], vector, tokens, ...(filters ? { filters } : {}) });
      // A word every visible chunk holds still finds them: it is worth little, never nothing.
      expect((await search(["سعر"], { tags: ["one"] })).lexical.map((c) => c.title)).toEqual(["1"]);
      // Two words in one token match together or not at all.
      expect((await search(["revit حضور"])).lexical).toEqual([]);
      return search(["سعر", "revit"]);
    });
    expect(lexical[0]?.title).toBe("1");
    expect(lexical.map((c) => c.title).sort()).toEqual(["0", "1", "2", "3"]);
    expect(lexical.every((c) => c.score > 0)).toBe(true);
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

  describe("ADR-087 §4–5 metadata, access and versions", () => {
    const fresh = async (title: string, patch: { tags?: string[]; accessGroups?: string[] }) => {
      const own = a.rows[1];
      if (!own) throw new Error("missing fixture");
      return db.withWorkspace(a.workspace.id, async (tx) => {
        const d = await upsertDocument(tx, {
          kbId: own.kb.id,
          sourceId: own.source.id,
          uri: `https://example.test/${randomBytes(4).toString("hex")}`,
          title,
        });
        await updateDocument(tx, d.id, { status: "ready", ...patch });
        await replaceChunks(tx, {
          kbId: own.kb.id,
          documentId: d.id,
          indexVersion: 1,
          rows: [
            {
              ordinal: 0,
              headingPath: [],
              text: `سياسة ${title}`,
              textNorm: `سياس ${title}`,
              lexTokens: `سياس ${title}`,
              embedding: vector,
              tokenCount: 2,
              meta: {},
            },
          ],
        });
        return { kbId: own.kb.id, doc: d };
      });
    };
    const lexical = (kbId: string, token: string, extra: Partial<Parameters<typeof searchCandidates>[2]> = {}) =>
      db
        .withWorkspace(a.workspace.id, (tx) =>
          searchCandidates(tx, a.bot.id, { kbIds: [kbId], vector, tokens: [token], ...extra }),
        )
        .then((r) => r.lexical.map((c) => c.documentId));

    test("tags and updatedAfter narrow both legs", async () => {
      const hr = await fresh("hrpolicy", { tags: ["hr", "policies"] });
      expect(await lexical(hr.kbId, "hrpolicy", { filters: { tags: ["hr"] } })).toEqual([hr.doc.id]);
      expect(await lexical(hr.kbId, "hrpolicy", { filters: { tags: ["finance"] } })).toEqual([]);
      expect(await lexical(hr.kbId, "hrpolicy", { filters: { updatedAfter: "2000-01-01T00:00:00.000Z" } })).toEqual([
        hr.doc.id,
      ]);
      expect(await lexical(hr.kbId, "hrpolicy", { filters: { updatedAfter: "2999-01-01T00:00:00.000Z" } })).toEqual([]);
    });

    test("a document with access groups is hidden unless the caller holds one of them", async () => {
      const secret = await fresh("payroll", { accessGroups: ["finance", 'hr"lead'] });
      expect(await lexical(secret.kbId, "payroll")).toEqual([]);
      expect(await lexical(secret.kbId, "payroll", { accessGroups: ["sales"] })).toEqual([]);
      expect(await lexical(secret.kbId, "payroll", { accessGroups: ["finance"] })).toEqual([secret.doc.id]);
      // Each group is its own parameter: quotes and commas cannot forge a second group.
      expect(await lexical(secret.kbId, "payroll", { accessGroups: ['hr"lead'] })).toEqual([secret.doc.id]);
      expect(await lexical(secret.kbId, "payroll", { accessGroups: ['sales","finance'] })).toEqual([]);
      const dense = await db.withWorkspace(a.workspace.id, (tx) =>
        searchCandidates(tx, a.bot.id, { kbIds: [secret.kbId], vector, tokens: [] }),
      );
      expect(dense.dense.map((c) => c.documentId)).not.toContain(secret.doc.id);
      const near = await db.withWorkspace(a.workspace.id, (tx) =>
        searchNeighbours(tx, a.bot.id, [secret.kbId], [{ documentId: secret.doc.id, ordinal: 1 }]),
      );
      expect(near).toEqual([]);
    });

    test("versions are recorded once per content, kept to twenty, and named on passages", async () => {
      const open = await fresh("versioned", {});
      const record = (hash: string) =>
        db.withWorkspace(a.workspace.id, (tx) =>
          recordDocumentVersion(tx, {
            documentId: open.doc.id,
            contentHash: hash.repeat(64),
            parsedKey: null,
            indexVersion: 1,
            chunkCount: 1,
            tokenCount: 2,
          }),
        );
      expect((await record("a")).version).toBe(1);
      expect((await record("a")).version).toBe(1);
      expect((await record("b")).version).toBe(2);
      const [hit] = (
        await db.withWorkspace(a.workspace.id, (tx) =>
          searchCandidates(tx, a.bot.id, { kbIds: [open.kbId], vector, tokens: ["versioned"] }),
        )
      ).lexical;
      expect(hit?.meta).toMatchObject({ version: 2 });
      for (let i = 0; i < 25; i++) await record(i % 2 ? "c" : "d");
      const versions = await db.withWorkspace(a.workspace.id, (tx) => listDocumentVersions(tx, open.doc.id));
      expect(versions).toHaveLength(20);
      expect(versions[0]?.version).toBe(27);
      expect(await db.withWorkspace(b.workspace.id, (tx) => listDocumentVersions(tx, open.doc.id))).toEqual([]);
    });
  });
});
