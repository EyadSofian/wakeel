import { expect, test } from "@playwright/test";
import { BOT } from "./canvas-fixtures";
import { mockApi, WS } from "./mock-api";

const KB = "kb_01m7a256m0a13warwhczsjhx9b";
const DOC = "doc_01m7a256m0a13warwhczsjhx9b";
const CHUNK = "chk_01m7a256m0a13warwhczsjhx9b";
const root = `/v1/workspaces/${WS}/bots/${BOT}/knowledge-bases`;
const path = `${root}/${KB}`;
const base = {
  id: KB,
  botId: BOT,
  name: "سياسة الاسترجاع",
  description: "",
  embeddingModel: "openai:text-embedding-3-large",
  settings: {},
  revision: '"fixture"',
};
const passage = "تقدر ترجع الطلب ORD-12 خلال ١٤ يومًا";
const stages = (done: number, running = 0, failed = 0) =>
  ["fetch", "parse", "normalise", "chunk"]
    .map((stage) => ({ stage, done, running: 0, failed: 0 }))
    .concat([{ stage: "embed", done: done - running - failed, running, failed }]);
const source = (over: Record<string, unknown>) => ({
  id: "src_01m7a256m0a13warwhczsjhx9b",
  lastSyncedAt: "2026-12-11T00:10:00.000Z",
  revision: '"fixture"',
  status: "ready",
  failed: 0,
  error: null,
  lastFailure: null,
  stages: [],
  ...over,
});
// One source of each state: reading, ready with gaps, ready, and a sync that failed.
const SOURCES = [
  source({
    id: "src_01m7a256m0a13warwhczsjhx9c",
    label: "https://shop.example/",
    kind: "crawl",
    documents: 144,
    ready: 120,
    stages: stages(144, 6),
  }),
  source({
    id: "src_01m7a256m0a13warwhczsjhx9d",
    label: "https://docs.example/",
    kind: "sitemap",
    documents: 40,
    ready: 26,
    failed: 14,
    lastFailure: { code: "model_unavailable", title: "The embedding model did not answer", stage: "embed" },
  }),
  source({ label: "دليل المرتجعات.pdf", kind: "file", documents: 1, ready: 1 }),
  source({
    id: "src_01m7a256m0a13warwhczsjhx9e",
    label: "https://blocked.example/",
    kind: "crawl",
    status: "failed",
    documents: 0,
    ready: 0,
    error: {
      code: "source_fetch_failed",
      title: "We could not fetch https://blocked.example/: the site's robots.txt does not allow it",
    },
  }),
];

for (const theme of ["light", "dark"] as const) {
  test(`Knowledge RTL document and trace in ${theme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
    await page.addInitScript((t) => localStorage.setItem("wakeel-studio-theme", t), theme);
    await page.setViewportSize({ width: theme === "light" ? 1440 : 1280, height: 900 });
    await mockApi(page, "rtl");
    let sourceAdded = false;
    await page.route(`**${root}**`, async (route) => {
      const endpoint = new URL(route.request().url()).pathname;
      if (endpoint === path) return route.fulfill({ json: base });
      if (endpoint === root) return route.fulfill({ json: { data: [base], nextCursor: null } });
      if (endpoint === `${path}/sources`) {
        return route.fulfill({ json: { data: sourceAdded ? SOURCES : [], nextCursor: null } });
      }
      const document = {
        id: DOC,
        title: "دليل المرتجعات",
        language: "ar",
        status: "ready",
        tokenCount: 12,
        quality: 0.9,
        // ADR-087 §4–5: tags, who may see it, and the version search serves.
        tags: ["سياسات", "الاسترجاع"],
        accessGroups: ["خدمة العملاء"],
        version: 3,
        managedBy: null,
        revision: '"doc-3"',
      };
      const synced = {
        ...document,
        id: "doc_01m7a256m0a13warwhczsjhx9c",
        title: "leave-policy.pdf",
        language: "en",
        tags: ["sharepoint:Documents/Policies"],
        accessGroups: ["entra:g-hr", "sharepoint:HR Members"],
        managedBy: "sharepoint",
      };
      if (endpoint === `${path}/documents`)
        return route.fulfill({ json: { data: [document, synced], nextCursor: null } });
      if (endpoint === `${path}/documents/${DOC}`)
        return route.fulfill({ json: { ...document, markdown: passage }, headers: { etag: document.revision } });
      if (endpoint === `${path}/documents/${DOC}/chunks`)
        return route.fulfill({
          json: {
            data: [
              {
                id: CHUNK,
                ordinal: 0,
                text: passage,
                headingPath: ["الاسترجاع"],
                context: "سياسة إرجاع الطلبات خلال ١٤ يومًا (returns policy)",
              },
            ],
            nextCursor: null,
          },
        });
      if (endpoint === `${path}/test-search`) {
        expect(route.request().postDataJSON()).toEqual({ query: "إزاي أرجع ORD-12؟" });
        const hit = { chunkId: CHUNK, score: 0.9 };
        return route.fulfill({
          json: {
            passages: [
              {
                chunkId: CHUNK,
                documentId: DOC,
                title: document.title,
                headingPath: [],
                text: passage,
                score: 0.9,
                cite: "[[c1]]",
                meta: {},
              },
            ],
            trace: {
              query: "إزاي أرجع ORD-12؟",
              queryNormalised: "ازاي ارجع ord 12",
              kbIds: [KB],
              dense: [hit],
              lexical: [hit],
              fused: [hit],
              reranked: [hit],
              returned: 1,
              startedAt: "2026-11-15T00:00:00.000Z",
              durationMs: 20,
            },
          },
        });
      }
      return route.fallback();
    });
    // An upload the server refuses stays in the queue with its reason and a retry.
    await page.route(`**/v1/workspaces/${WS}/files`, (route) =>
      route.request().method() === "POST"
        ? route.fulfill({
            status: 413,
            contentType: "application/problem+json",
            body: JSON.stringify({
              type: "about:blank",
              title: "That is larger than 50 MB",
              status: 413,
              code: "payload_too_large",
              fix: "Send less data in one request.",
              requestId: "req_01m9es2j2qzp9vvvrfg07epa08",
            }),
          })
        : route.fallback(),
    );
    await page.goto(`/w/${WS}/b/${BOT}/knowledge`);
    await page.getByRole("link", { name: base.name }).click();
    await expect(page.getByText("Drop your knowledge here")).toBeVisible();
    await expect(page.getByText(/Nothing here yet/)).toBeVisible();
    await expect(page).toHaveScreenshot(`knowledge-empty-${theme}.png`);
    sourceAdded = true;
    await page.reload();
    const site = page.getByRole("article", { name: "https://shop.example/" });
    await expect(site.getByText("120 of 144 documents ready")).toBeVisible();
    await expect(site.getByRole("listitem").filter({ hasText: "Embedding" })).toHaveAttribute("aria-current", "step");
    const partial = page.getByRole("article", { name: "https://docs.example/" });
    await expect(partial.getByText("14 could not be read")).toBeVisible();
    await expect(partial.getByText("The embedding model did not answer")).toBeVisible();
    await expect(page.getByRole("status").filter({ hasText: "Reading 1 source" })).toBeVisible();
    await page.locator('input[type="file"]').setInputFiles({
      name: "كتالوج الأسعار.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from("%PDF-1.4"),
    });
    const upload = page.getByRole("list", { name: "Uploads" }).getByRole("listitem");
    await expect(upload.getByText("That is larger than 50 MB")).toBeVisible();
    await expect(upload.getByRole("button", { name: "Retry" })).toBeVisible();
    await expect(page).toHaveScreenshot(`knowledge-sources-${theme}.png`, { fullPage: true });
    await page.getByRole("button", { name: "Documents", exact: true }).click();
    await expect(page.getByText("Ready", { exact: true }).first()).toBeVisible();
    await page.getByRole("button", { name: "دليل المرتجعات" }).click();
    const preview = page.getByRole("region", { name: "Document preview" });
    await expect(preview.getByText(passage).first()).toHaveCSS("direction", "rtl");
    const documentsTable = page.getByRole("table", { name: "Documents" });
    await expect(documentsTable.getByText("خدمة العملاء")).toBeVisible();
    await expect(documentsTable.getByText("2 groups")).toBeVisible();
    await expect(documentsTable.getByText("سياسات · الاسترجاع")).toBeVisible();
    const access = preview.getByRole("region", { name: "Access and tags" });
    await expect(access.getByRole("textbox", { name: "Who can see it" })).toHaveValue("خدمة العملاء");
    await expect(access.getByRole("textbox", { name: "Tags" })).toHaveCSS("direction", "rtl");
    await expect(preview.getByText("(returns policy)", { exact: false })).toBeVisible();
    await expect(page).toHaveScreenshot(`knowledge-documents-${theme}.png`);
    await page.getByRole("button", { name: "Test search", exact: true }).click();
    await page.getByRole("textbox", { name: "Search query" }).fill("إزاي أرجع ORD-12؟");
    await page.getByRole("button", { name: "Search", exact: true }).click();
    await page.getByRole("button", { name: "Why", exact: true }).click();
    const trace = page.getByRole("region", { name: "Retrieval trace" });
    await expect(trace.getByRole("row")).toHaveCount(5);
    await expect(page).toHaveScreenshot(`knowledge-search-${theme}.png`);
  });
}
