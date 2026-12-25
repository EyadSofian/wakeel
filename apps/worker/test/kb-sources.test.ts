import { randomBytes } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { Writable } from "node:stream";
import type { DatabaseAsk, DatabasePort } from "@wakeel/connectors";
import { newId } from "@wakeel/contracts";
import {
  createBot,
  createDatabase,
  createIntegration,
  createKnowledgeBase,
  createSource,
  createWorkspace,
  type Database,
  getSource,
  type Keyring,
  listDocuments,
  memoryObjectStore,
  sql,
} from "@wakeel/db";
import { type StartedTestDatabase, startTestDatabase, superuserQuery } from "@wakeel/db/testing";
import type { CrawlClock, HttpGet } from "@wakeel/retrieval";
import { createLogger } from "@wakeel/telemetry";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { enqueueDueSyncs, type IngestDeps, type IngestJob, runStage, syncSource } from "../src/kb/index";

/**
 * Task 8.5 acceptance against a local test site and real Postgres: the crawl respects robots.txt and
 * its limits; on re-sync changed pages re-index, unchanged pages stop at fetch, removed pages are
 * deleted. In production `get` goes through egress (which refuses loopback addresses by design);
 * here it calls the local site directly.
 */
let database: StartedTestDatabase;
let db: Database;
let server: Server;
let origin = "";
const logger = createLogger({
  service: "worker",
  level: "silent",
  destination: new Writable({ write: (_c, _e, d) => d() }),
});

/** The site's pages; tests change them between syncs. */
const pages = new Map<string, { type: string; body: string }>();
const hits: string[] = [];
const page = (title: string, body: string, links: string[] = []) => ({
  type: "text/html; charset=utf-8",
  body: `<!doctype html><html lang="ar"><head><title>${title}</title></head><body><main><article><h1>${title}</h1><p>${body}</p>${links
    .map((l) => `<a href="${l}">${l}</a>`)
    .join(" ")}</article></main></body></html>`,
});

function resetSite() {
  pages.clear();
  pages.set("/robots.txt", { type: "text/plain", body: "User-agent: *\nDisallow: /private\n" });
  pages.set(
    "/",
    page("الرئيسية", "مرحبا بكم في متجرنا. نبيع الشاي والقهوة.", ["/shipping", "/returns", "/private/admin", "/faq"]),
  );
  pages.set("/shipping", page("الشحن", "يصل الطلب داخل القاهرة خلال يومين.", ["/shipping/rates"]));
  pages.set("/shipping/rates", page("أسعار الشحن", "تكلفة الشحن ٥٠ جنيها.", ["/shipping/rates/deep"]));
  pages.set("/shipping/rates/deep", page("عميق", "هذه الصفحة أعمق من الحد."));
  pages.set("/returns", page("الاسترجاع", "يمكن الاسترجاع خلال ١٤ يوما."));
  pages.set("/faq", page("الأسئلة", "أسئلة شائعة عن الطلبات."));
  pages.set("/private/admin", page("لوحة", "سري"));
}

beforeAll(async () => {
  database = await startTestDatabase();
  db = createDatabase({ url: database.urls.rw, maxConnections: 6 });
  server = createServer((req, res) => {
    const path = new URL(req.url ?? "/", "http://x").pathname;
    hits.push(path);
    const p = pages.get(path);
    if (!p) {
      res.writeHead(404).end("not found");
      return;
    }
    res.writeHead(200, { "content-type": p.type }).end(p.body);
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise((r) => server?.close(r));
  await db?.close();
  await database?.stop();
});

const direct: HttpGet = async (url, headers) => {
  const res = await fetch(url, { headers });
  return {
    status: res.status,
    headers: Object.fromEntries(res.headers),
    body: new Uint8Array(await res.arrayBuffer()),
    url: res.url,
  };
};

function harness() {
  let now = Date.parse("2026-11-15T10:00:00Z");
  const clock: CrawlClock = {
    now: () => now,
    sleep: async (ms) => {
      now += ms;
    },
  };
  const queue: IngestJob[] = [];
  const outcomes: string[] = [];
  const ingest: IngestDeps = {
    db,
    objectStore: memoryObjectStore(),
    parser: { parse: async () => Promise.reject(new Error("no PDFs on this site")) },
    ocr: async () => undefined,
    embed: () => async (values) => values.map(() => Array.from({ length: 1024 }, (_, i) => (i === 0 ? 1 : 0))),
    fetchRemote: async ({ url }) => {
      const r = await direct(url, {});
      return { body: r.body, mime: (r.headers["content-type"] ?? "").split(";")[0] as string, name: url };
    },
    enqueue: async (job) => void queue.push(job),
    logger,
  };
  const sync = {
    db,
    get: () => direct,
    clock,
    minIntervalMs: 1000,
    enqueueIngest: async (job: IngestJob) => void queue.push(job),
    logger,
  };
  async function drain() {
    while (queue.length) {
      const job = queue.shift() as IngestJob;
      outcomes.push(`${job.stage}:${await runStage(ingest, job)}`);
    }
  }
  return { sync, ingest, drain, outcomes, clock: () => now };
}

async function tenant() {
  const userId = newId("usr");
  await superuserQuery(database.urls, "insert into users (id, email, name) values ($1, $2, 'KB')", [
    userId,
    `${userId}@example.test`,
  ]);
  const { workspace } = await createWorkspace(db, { name: "KB", slug: `src-${userId.slice(-8)}`, ownerUserId: userId });
  const bot = await db.withWorkspace(workspace.id, (tx) =>
    createBot(tx, { name: "متجر", slug: "shop", createdBy: userId }),
  );
  const kb = await db.withWorkspace(workspace.id, (tx) =>
    createKnowledgeBase(tx, { botId: bot.id, name: "الموقع", embeddingModel: "openai:text-embedding-3-large" }),
  );
  return { ws: workspace.id, kb };
}

const uris = async (ws: string, sourceId: string) =>
  (await db.withWorkspace(ws, (tx) => listDocuments(tx, { sourceId }))).map((d) => new URL(d.uri).pathname).sort();

const chunkTexts = async (ws: string) =>
  db.withWorkspace(ws, async (tx) =>
    (await tx.execute(sql`select text from kb_chunks order by text`)).rows.map((r) => String(r["text"])),
  );

describe("crawl source against a local site", () => {
  test("first sync respects robots and depth, then re-sync re-indexes changes and deletes removed pages", async () => {
    resetSite();
    const t = await tenant();
    const h = harness();
    const source = await db.withWorkspace(t.ws, (tx) =>
      createSource(tx, { kbId: t.kb.id, kind: "crawl", config: { url: `${origin}/`, maxDepth: 2, maxPages: 10 } }),
    );

    const first = await syncSource(h.sync, t.ws, source.id);
    expect(await uris(t.ws, source.id)).toEqual(["/", "/faq", "/returns", "/shipping", "/shipping/rates"]);
    expect(first.skipped).toEqual(expect.arrayContaining([{ url: `${origin}/private/admin`, reason: "robots" }]));
    expect(hits).not.toContain("/private/admin");
    expect(hits).not.toContain("/shipping/rates/deep");
    await h.drain();
    expect((await chunkTexts(t.ws)).join("\n")).toContain("يمكن الاسترجاع خلال ١٤ يوما.");
    const after = await db.withWorkspace(t.ws, (tx) => getSource(tx, source.id));
    expect(after.status).toBe("ready");
    expect(after.lastSyncedAt).not.toBeNull();

    // The site changes: returns policy updated, FAQ removed.
    pages.set("/returns", page("الاسترجاع", "يمكن الاسترجاع خلال ٣٠ يوما."));
    pages.delete("/faq");
    h.outcomes.length = 0;
    const second = await syncSource(h.sync, t.ws, source.id);
    expect(second.removed).toBe(1);
    expect(await uris(t.ws, source.id)).toEqual(["/", "/returns", "/shipping", "/shipping/rates"]);
    await h.drain();
    const texts = (await chunkTexts(t.ws)).join("\n");
    expect(texts).toContain("يمكن الاسترجاع خلال ٣٠ يوما.");
    expect(texts).not.toContain("١٤ يوما");
    expect(texts).not.toContain("أسئلة شائعة");
    // Three pages did not change: each stopped at fetch. One changed and ran every stage.
    expect(h.outcomes.filter((o) => o.endsWith("fetch:unchanged"))).toHaveLength(3);
    expect(h.outcomes.filter((o) => o.endsWith("index:done"))).toHaveLength(1);
  });

  test("the parse stage stores what each page says about itself (ADR-093 §1)", async () => {
    resetSite();
    pages.set("/returns", {
      type: "text/html; charset=utf-8",
      body: `<!doctype html><html lang="ar"><head><title>سياسة الاسترجاع | متجر الشاي</title>
        <meta property="og:site_name" content="متجر الشاي">
        <meta property="og:image" content="https://cdn.tea.example/returns.jpg">
        <meta name="description" content="الاسترجاع خلال ١٤ يوما من الاستلام.">
        <script type="application/ld+json">{"@type":"Product","name":"شاي أخضر","offers":{"price":"120","priceCurrency":"EGP"}}</script>
        </head><body><main><article><h1>سياسة الاسترجاع</h1><p>يمكن الاسترجاع خلال ١٤ يوما.</p></article></main></body></html>`,
    });
    const t = await tenant();
    const h = harness();
    const source = await db.withWorkspace(t.ws, (tx) =>
      createSource(tx, { kbId: t.kb.id, kind: "crawl", config: { url: `${origin}/`, maxDepth: 1, maxPages: 10 } }),
    );
    await syncSource(h.sync, t.ws, source.id);
    await h.drain();
    const docs = await db.withWorkspace(t.ws, (tx) => listDocuments(tx, { sourceId: source.id }));
    const returns = docs.find((d) => d.uri.endsWith("/returns"));
    expect((returns?.meta as { page?: unknown } | undefined)?.page).toEqual({
      url: `${origin}/returns`,
      // No og:title: the JSON-LD product's name comes before the <title> tag.
      title: "شاي أخضر",
      description: "الاسترجاع خلال ١٤ يوما من الاستلام.",
      image: "https://cdn.tea.example/returns.jpg",
      kind: "product",
      price: { amount: "120", currency: "EGP" },
      siteName: "متجر الشاي",
    });
    // The home page has no picture: it is stored, but it is not a page that can show as a card.
    const home = docs.find((d) => new URL(d.uri).pathname === "/");
    expect((home?.meta as { page?: unknown } | undefined)?.page).toEqual({
      url: `${origin}/`,
      title: "الرئيسية",
      kind: "page",
      siteName: "127.0.0.1",
    });
  });

  test("each page is stored and queued for reading while the crawl is still walking the site", async () => {
    resetSite();
    const t = await tenant();
    const h = harness();
    const source = await db.withWorkspace(t.ws, (tx) =>
      createSource(tx, { kbId: t.kb.id, kind: "crawl", config: { url: `${origin}/`, maxDepth: 2, maxPages: 10 } }),
    );
    // Record, at each queued page, how many site requests had been made and how many documents
    // the source showed: both must be mid-crawl, not at its end.
    const at: { hits: number; documents: number }[] = [];
    const sync = {
      ...h.sync,
      enqueueIngest: async (job: IngestJob) => {
        const documents = (await db.withWorkspace(t.ws, (tx) => listDocuments(tx, { sourceId: source.id }))).length;
        at.push({ hits: hits.length, documents });
        await h.sync.enqueueIngest(job);
      },
    };
    hits.length = 0;
    const result = await syncSource(sync, t.ws, source.id);
    expect(result.documents).toBe(5);
    expect(at).toHaveLength(5);
    expect(at[0]?.hits).toBeLessThan(hits.length);
    expect(at.map((x) => x.documents)).toEqual([1, 2, 3, 4, 5]);
  });

  test("the crawler never sends two requests to the site within a second", async () => {
    resetSite();
    const t = await tenant();
    const h = harness();
    const times: number[] = [];
    const timed = {
      ...h.sync,
      get: () =>
        (async (url, headers) => {
          times.push(h.clock());
          return direct(url, headers);
        }) as HttpGet,
    };
    const source = await db.withWorkspace(t.ws, (tx) =>
      createSource(tx, { kbId: t.kb.id, kind: "crawl", config: { url: `${origin}/`, maxDepth: 1, maxPages: 3 } }),
    );
    await syncSource(timed, t.ws, source.id);
    for (let i = 1; i < times.length; i++)
      expect((times[i] as number) - (times[i - 1] as number)).toBeGreaterThanOrEqual(1000);
    expect(await uris(t.ws, source.id)).toHaveLength(3);
  });

  test("a site that is down fails the sync and deletes nothing", async () => {
    resetSite();
    const t = await tenant();
    const h = harness();
    const source = await db.withWorkspace(t.ws, (tx) =>
      createSource(tx, { kbId: t.kb.id, kind: "crawl", config: { url: `${origin}/`, maxDepth: 1, maxPages: 5 } }),
    );
    await syncSource(h.sync, t.ws, source.id);
    const before = await uris(t.ws, source.id);
    pages.delete("/");
    await expect(syncSource(h.sync, t.ws, source.id)).rejects.toMatchObject({ code: "source_fetch_failed" });
    expect(await uris(t.ws, source.id)).toEqual(before);
    expect((await db.withWorkspace(t.ws, (tx) => getSource(tx, source.id))).status).toBe("failed");
  });

  test("a sitemap source lists its pages; a URL source refused by robots fails", async () => {
    resetSite();
    pages.set("/sitemap.xml", {
      type: "application/xml",
      body: `<urlset><url><loc>${origin}/returns</loc></url><url><loc>${origin}/private/admin</loc></url></urlset>`,
    });
    const t = await tenant();
    const h = harness();
    const sm = await db.withWorkspace(t.ws, (tx) =>
      createSource(tx, { kbId: t.kb.id, kind: "sitemap", config: { url: `${origin}/sitemap.xml` } }),
    );
    await syncSource(h.sync, t.ws, sm.id);
    expect(await uris(t.ws, sm.id)).toEqual(["/returns"]);
    const blocked = await db.withWorkspace(t.ws, (tx) =>
      createSource(tx, { kbId: t.kb.id, kind: "url", config: { url: `${origin}/private/admin` } }),
    );
    await expect(syncSource(h.sync, t.ws, blocked.id)).rejects.toMatchObject({ code: "source_fetch_failed" });
  });

  test("text and URL sources become one document each", async () => {
    resetSite();
    const t = await tenant();
    const h = harness();
    const text = await db.withWorkspace(t.ws, (tx) =>
      createSource(tx, {
        kbId: t.kb.id,
        kind: "text",
        config: { title: "ساعات العمل", text: "من ٩ صباحا إلى ٥ مساء" },
      }),
    );
    const url = await db.withWorkspace(t.ws, (tx) =>
      createSource(tx, { kbId: t.kb.id, kind: "url", config: { url: `${origin}/shipping` } }),
    );
    expect((await syncSource(h.sync, t.ws, text.id)).documents).toBe(1);
    expect((await syncSource(h.sync, t.ws, url.id)).documents).toBe(1);
    await h.drain();
    const texts = (await chunkTexts(t.ws)).join("\n");
    expect(texts).toContain("من ٩ صباحا إلى ٥ مساء");
    expect(texts).toContain("يصل الطلب داخل القاهرة خلال يومين.");
  });
});

describe("scheduled re-sync", () => {
  test("due sources across workspaces are enqueued; not-due and unscheduled ones are not", async () => {
    resetSite();
    const a = await tenant();
    const b = await tenant();
    const mk = (t: { ws: string; kb: { id: string } }, schedule: string | null) =>
      db.withWorkspace(t.ws, (tx) =>
        createSource(tx, { kbId: t.kb.id, kind: "url", config: { url: `${origin}/` }, schedule }),
      );
    const due = await mk(a, "1 day");
    const dueB = await mk(b, "1 hour");
    const fresh = await mk(a, "7 days");
    const never = await mk(b, null);
    await superuserQuery(
      database.urls,
      "update kb_sources set last_synced_at = now() - interval '2 days', status = 'ready' where id = $1",
      [due.id],
    );
    await superuserQuery(
      database.urls,
      "update kb_sources set last_synced_at = now() - interval '2 days', status = 'ready' where id = $1",
      [fresh.id],
    );
    const queued: string[] = [];
    await enqueueDueSyncs({ db, enqueueSync: async (j) => void queued.push(j.sourceId) }, new Date(), 1000);
    expect(queued).toEqual(expect.arrayContaining([due.id, dueB.id]));
    expect(queued).not.toContain(fresh.id);
    expect(queued).not.toContain(never.id);
  });
});

describe("ADR-087 §6 SharePoint source (8.20)", () => {
  const enc = new TextEncoder();
  const ok = (body: unknown) => ({ status: 200, headers: {}, body: enc.encode(JSON.stringify(body)) });
  const SECRET = "app-secret-value-123";

  /** A fake tenant: a site, a library, files with content and permissions; tests edit it between syncs. */
  function fakeSharePoint() {
    const files = new Map<string, { path: string; cTag: string; text: string; groups: string[] }>();
    const calls: string[] = [];
    const http = async (r: { method: string; url: string; headers: Record<string, string>; body?: string }) => {
      calls.push(`${r.method} ${r.url.split("?")[0]}`);
      if (r.url.startsWith("https://login.microsoftonline.com/")) {
        return new URLSearchParams(r.body).get("client_secret") === SECRET
          ? ok({ access_token: "tok" })
          : { status: 401, headers: {}, body: enc.encode("{}") };
      }
      if (r.headers["authorization"] !== "Bearer tok") return { status: 401, headers: {}, body: enc.encode("{}") };
      if (r.url.includes("/sites/contoso.sharepoint.com:/sites/HR")) return ok({ id: "site-1" });
      if (r.url.includes("/sites/site-1/drives")) return ok({ value: [{ id: "drive-1", name: "Documents" }] });
      if (r.url.includes("/root/delta"))
        return ok({
          value: [...files].map(([name, f]) => ({
            id: `item-${name}`,
            name,
            file: {},
            size: f.text.length,
            webUrl: `https://contoso.sharepoint.com/sites/HR/Shared%20Documents${f.path}/${encodeURIComponent(name)}`,
            cTag: f.cTag,
            parentReference: { path: `/drive/root:${f.path}` },
            lastModifiedDateTime: "2026-12-01T10:00:00Z",
          })),
        });
      const perm = /items\/item-([^/]+)\/permissions/.exec(r.url);
      if (perm) {
        const f = files.get(decodeURIComponent(perm[1] as string));
        return ok({ value: (f?.groups ?? []).map((id) => ({ roles: ["read"], grantedToV2: { group: { id } } })) });
      }
      const content = /items\/item-([^/]+)\/content/.exec(r.url);
      if (content) {
        const f = files.get(decodeURIComponent(content[1] as string));
        return { status: 200, headers: {}, body: enc.encode(f?.text ?? "") };
      }
      return { status: 404, headers: {}, body: enc.encode("{}") };
    };
    const port = {
      http: () => http,
      clientSecret: async (_ws: string, name: string) => (name === "hr.sp_secret" ? SECRET : undefined),
    };
    return { files, calls, port };
  }

  const spConfig = {
    siteUrl: "https://contoso.sharepoint.com/sites/HR",
    library: "Documents",
    folder: "Policies",
    tenantId: "00000000-0000-0000-0000-000000000001",
    clientId: "00000000-0000-0000-0000-000000000002",
    clientSecret: "hr.sp_secret",
    syncPermissions: true,
    maxFiles: 100,
  };

  const docs = async (ws: string, sourceId: string) =>
    (await db.withWorkspace(ws, (tx) => listDocuments(tx, { sourceId })))
      .map((d) => ({ title: d.title, status: d.status, tags: d.tags, groups: d.accessGroups }))
      .sort((a, b) => a.title.localeCompare(b.title));

  test("syncs a library folder: documents with folder tags and permission groups, indexed through Graph", async () => {
    const t = await tenant();
    const h = harness();
    const sp = fakeSharePoint();
    sp.files.set("leave.md", {
      path: "/Policies",
      cTag: "c1",
      text: "# الإجازات\n\nثلاثون يوما في السنة.",
      groups: ["g-hr"],
    });
    sp.files.set("pay.md", { path: "/Policies/Finance", cTag: "c1", text: "# الرواتب\n\nتصرف يوم ٢٥.", groups: [] });
    sp.files.set("other.md", { path: "/Other", cTag: "c1", text: "خارج المجلد", groups: [] });
    const sync = { ...h.sync, sharepoint: sp.port };
    const source = await db.withWorkspace(t.ws, (tx) =>
      createSource(tx, { kbId: t.kb.id, kind: "sharepoint", config: spConfig, schedule: "1 hour" }),
    );
    const result = await syncSource(sync, t.ws, source.id);
    expect(result.documents).toBe(2);
    h.ingest.sharepoint = sp.port;
    await h.drain();
    expect(await docs(t.ws, source.id)).toEqual([
      { title: "leave.md", status: "ready", tags: ["sharepoint:Documents/Policies"], groups: ["entra:g-hr"] },
      {
        title: "pay.md",
        status: "ready",
        tags: ["sharepoint:Documents/Policies/Finance"],
        groups: ["sharepoint:restricted"],
      },
    ]);
    expect(await chunkTexts(t.ws)).toEqual(expect.arrayContaining(["ثلاثون يوما في السنة.", "تصرف يوم ٢٥."]));
    expect(sp.calls.some((c) => c.includes(SECRET))).toBe(false);
  });

  test("re-sync: unchanged files are not downloaded, changed ones re-index, permission changes apply, removed files go", async () => {
    const t = await tenant();
    const h = harness();
    const sp = fakeSharePoint();
    h.ingest.sharepoint = sp.port;
    sp.files.set("a.md", { path: "/Policies", cTag: "c1", text: "# أ\n\nالنص الأول.", groups: ["g1"] });
    sp.files.set("b.md", { path: "/Policies", cTag: "c1", text: "# ب\n\nنص ب.", groups: ["g1"] });
    sp.files.set("c.md", { path: "/Policies", cTag: "c1", text: "# ج\n\nنص ج.", groups: ["g1"] });
    const sync = { ...h.sync, sharepoint: sp.port };
    const source = await db.withWorkspace(t.ws, (tx) =>
      createSource(tx, { kbId: t.kb.id, kind: "sharepoint", config: spConfig }),
    );
    await syncSource(sync, t.ws, source.id);
    await h.drain();
    sp.calls.length = 0;
    h.outcomes.length = 0;

    sp.files.set("a.md", { path: "/Policies", cTag: "c2", text: "# أ\n\nالنص المعدل.", groups: ["g1"] });
    sp.files.set("b.md", { path: "/Policies", cTag: "c1", text: "# ب\n\nنص ب.", groups: ["g2"] });
    sp.files.delete("c.md");
    const again = await syncSource(sync, t.ws, source.id);
    expect(again.removed).toBe(1);
    await h.drain();
    expect(sp.calls.filter((c) => c.endsWith("/content"))).toEqual([
      "GET https://graph.microsoft.com/v1.0/drives/drive-1/items/item-a.md/content",
    ]);
    expect(await docs(t.ws, source.id)).toEqual([
      { title: "a.md", status: "ready", tags: ["sharepoint:Documents/Policies"], groups: ["entra:g1"] },
      { title: "b.md", status: "ready", tags: ["sharepoint:Documents/Policies"], groups: ["entra:g2"] },
    ]);
    expect(await chunkTexts(t.ws)).toContain("النص المعدل.");
    expect(await chunkTexts(t.ws)).not.toContain("نص ج.");
  });

  test("a missing secret fails the source with a code that names the secret, never a value", async () => {
    const t = await tenant();
    const h = harness();
    const sp = fakeSharePoint();
    const source = await db.withWorkspace(t.ws, (tx) =>
      createSource(tx, { kbId: t.kb.id, kind: "sharepoint", config: { ...spConfig, clientSecret: "missing.secret" } }),
    );
    await expect(syncSource({ ...h.sync, sharepoint: sp.port }, t.ws, source.id)).rejects.toMatchObject({
      code: "source_fetch_failed",
    });
    const stored = await db.withWorkspace(t.ws, (tx) => getSource(tx, source.id));
    expect(stored.status).toBe("failed");
    expect(JSON.stringify(stored.error)).toContain("missing.secret");
    expect(sp.calls).toEqual([]);
  });

  test("an empty listing fails rather than deleting every document", async () => {
    const t = await tenant();
    const h = harness();
    const sp = fakeSharePoint();
    h.ingest.sharepoint = sp.port;
    sp.files.set("a.md", { path: "/Policies", cTag: "c1", text: "# أ\n\nنص.", groups: [] });
    const sync = { ...h.sync, sharepoint: sp.port };
    const source = await db.withWorkspace(t.ws, (tx) =>
      createSource(tx, { kbId: t.kb.id, kind: "sharepoint", config: spConfig }),
    );
    await syncSource(sync, t.ws, source.id);
    sp.files.clear();
    await expect(syncSource(sync, t.ws, source.id)).rejects.toMatchObject({ code: "source_fetch_failed" });
    expect(await docs(t.ws, source.id)).toHaveLength(1);
  });

  test("scheduled SharePoint sources are due like sitemaps", async () => {
    const t = await tenant();
    const source = await db.withWorkspace(t.ws, (tx) =>
      createSource(tx, { kbId: t.kb.id, kind: "sharepoint", config: spConfig, schedule: "1 hour" }),
    );
    const queued: string[] = [];
    await enqueueDueSyncs({ db, enqueueSync: async (j) => void queued.push(j.sourceId) }, new Date(), 1000);
    expect(queued).toContain(source.id);
  });
});

/** ADR-137 §4: rows of a customer's database, one document each. */
describe("database source", () => {
  const PASSWORD = "db-password-canary-kb";
  const keyring: Keyring = { current: { version: 1, key: new Uint8Array(randomBytes(32)) } };
  type Row = [id: number, title: string, body: string | null, price: number];
  const COLUMNS = ["id", "title", "body", "price"];

  async function setup(change: Record<string, unknown> = {}) {
    const t = await tenant();
    const h = harness();
    let rows: Row[] = [
      [1, "شاي أخضر", "شاي طبيعي من الصين.\nيقدم ساخنا أو باردا.", 120],
      [2, "قهوة تركي", "بن محوج.", 90],
    ];
    let more = false;
    const asked: DatabaseAsk[] = [];
    const open = (): DatabasePort => async (server, ask) => {
      expect(server.password).toBe(PASSWORD);
      asked.push(ask ?? {});
      return { columns: COLUMNS, rows, more };
    };
    const connection = await db.withWorkspace(t.ws, async (tx) =>
      createIntegration(tx, keyring, {
        provider: "database",
        name: "المتجر",
        settings: { engine: "mysql", host: "db.example.com", port: 3306, database: "shop", username: "reader" },
        secrets: { password: PASSWORD },
        userId: (await listWorkspaceOwner(t.ws)) as string,
        checkedAt: new Date(h.clock()),
      }),
    );
    const source = await db.withWorkspace(t.ws, (tx) =>
      createSource(tx, {
        kbId: t.kb.id,
        kind: "database",
        schedule: "1 hour",
        config: {
          name: "المنتجات",
          connectionId: connection.id,
          query: "select id, title, body, price from products",
          keyColumn: "ID",
          titleColumn: "title",
          ...change,
        },
      }),
    );
    const sync = { ...h.sync, databases: { keyring, open, objectStore: h.ingest.objectStore } };
    const run = async () => {
      const result = await syncSource(sync, t.ws, source.id);
      const started = h.outcomes.length;
      await h.drain();
      return { result, stages: h.outcomes.slice(started) };
    };
    const titles = async () =>
      (await db.withWorkspace(t.ws, (tx) => listDocuments(tx, { sourceId: source.id })))
        .map((d) => `${d.uri} ${d.title} ${d.status}`)
        .sort();
    const set = (next: Row[], cut = false) => {
      rows = next;
      more = cut;
    };
    return { t, run, titles, set, asked, source, rows: () => rows };
  }

  const listWorkspaceOwner = async (ws: string) =>
    (await superuserQuery(database.urls, "select user_id from memberships where workspace_id = $1", [ws]))[0]?.[
      "user_id"
    ];

  test("each row becomes a searchable document that keeps its column names", async () => {
    const s = await setup();
    expect((await s.run()).result).toEqual({ documents: 2, removed: 0, skipped: [] });
    expect(await s.titles()).toEqual(["row:1 شاي أخضر ready", "row:2 قهوة تركي ready"]);
    const text = (await chunkTexts(s.t.ws)).join("\n");
    expect(text).toContain("price: 120");
    expect(text).toContain("يقدم ساخنا أو باردا.");
    expect(s.asked[0]).toMatchObject({ query: { values: {} }, maxRows: 1_000 });
  });

  test("the next sync reads only what changed, and drops rows that are gone", async () => {
    const s = await setup();
    await s.run();
    expect((await s.run()).stages).toEqual([]);
    s.set([[1, "شاي أخضر", "الوصف الجديد.", 150]]);
    const again = await s.run();
    expect(again.result.removed).toBe(1);
    expect(again.stages[0]).toBe("fetch:done");
    expect(await s.titles()).toEqual(["row:1 شاي أخضر ready"]);
    const text = (await chunkTexts(s.t.ws)).join("\n");
    expect(text).toContain("price: 150");
    expect(text).not.toContain("بن محوج");
  });

  test("an empty answer, a missing column or a repeated key fails without losing what we have", async () => {
    const s = await setup();
    await s.run();
    const before = await s.titles();
    s.set([]);
    await expect(s.run()).rejects.toMatchObject({ code: "source_fetch_failed" });
    s.set([
      [1, "أ", null, 1],
      [1, "ب", null, 2],
    ]);
    await expect(s.run()).rejects.toMatchObject({ code: "source_fetch_failed" });
    expect(await s.titles()).toEqual(before);
    const wrong = await setup({ keyColumn: "sku" });
    await expect(wrong.run()).rejects.toThrow(/sku/);
  });

  test("past the row limit it says so and deletes nothing", async () => {
    const s = await setup();
    await s.run();
    s.set([[1, "شاي أخضر", null, 1]], true);
    const cut = await s.run();
    expect(cut.result).toMatchObject({ removed: 0, skipped: [{ reason: "limit" }] });
    expect(await s.titles()).toHaveLength(2);
  });

  test("is part of the scheduled re-sync", async () => {
    const s = await setup();
    await s.run();
    const later = new Date(Date.parse("2026-11-15T10:00:00Z") + 2 * 3_600_000);
    const queued: string[] = [];
    await enqueueDueSyncs({ db, enqueueSync: async (j) => void queued.push(j.sourceId) }, later, 1000);
    expect(queued).toContain(s.source.id);
  });
});
