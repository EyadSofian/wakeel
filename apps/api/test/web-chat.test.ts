import { randomBytes } from "node:crypto";
import { fakeModel } from "@langchain/core/testing";
import { newId } from "@wakeel/contracts";
import { superuserQuery } from "@wakeel/db/testing";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { type Browser, type Stack, signUp, startStack } from "./stack";

/**
 * ADR-124 §2: a web chat channel's widget settings as one document with ETag / If-Match, keys the
 * widget does not own kept, other kinds and other workspaces refused, and the identity secret shown
 * once and never read back.
 */
let stack: Stack;
const drafter = fakeModel();

beforeAll(async () => {
  // No embedding model: the excerpt search fails quietly and the draft uses page titles only.
  const noSearch = async () => {
    throw new Error("no embedding model in this test");
  };
  stack = await startStack({
    inbox: true,
    bridge: true,
    agents: { llm: { chatModel: async () => drafter as never, embed: noSearch, rerank: noSearch } },
  });
});

afterAll(async () => {
  await stack?.stop();
});

const slug = () => `w-${randomBytes(4).toString("hex")}`;
const su = (q: string, params: unknown[] = []) => superuserQuery(stack.pg.urls, q, params);

async function workspace(owner?: Browser) {
  const me = owner ?? (await signUp(stack.app));
  const ws = (await me.send("POST", "/v1/workspaces", { name: "Web chat", slug: slug() })).json().id as string;
  const base = `/v1/workspaces/${ws}`;
  const made = await me.send("POST", `${base}/channels`, {
    kind: "web_chat",
    name: "Website",
    settings: {
      title: "Old",
      origins: ["https://engosoft.example"],
      desk: { kind: "chatwoot", baseUrl: "https://desk.example", accountId: 1, inboxId: 29 },
    },
  });
  expect(made.statusCode, made.body).toBe(201);
  return { me, ws, base, channelId: made.json().channel.id as string };
}

const popup = {
  text: "عندك سؤال عن **{{course}}**؟ اسألني",
  ask: "عايز أعرف تفاصيل كورس Revit",
  link: "https://engosoft.example/courses/revit",
  showOn: ["/courses/"],
  guestOnly: true,
  activeFrom: "2026-12-01",
  activeUntil: "2026-12-31",
};

describe("web chat widget", () => {
  test("reads, saves with If-Match, keeps origins and desk, and refuses a stale ETag", async () => {
    const t = await workspace();
    const url = `${t.base}/channels/${t.channelId}/widget`;
    const read = await t.me.get(url);
    expect(read.statusCode, read.body).toBe(200);
    expect(read.json()).toMatchObject({
      channelId: t.channelId,
      settings: { title: "Old" },
      origins: ["https://engosoft.example"],
      hasIdentitySecret: false,
      scriptUrl: expect.stringMatching(new RegExp(`/chat/v1/${t.channelId}\\.js$`)),
    });
    expect(read.json().settings).not.toHaveProperty("desk");
    const etag = read.headers["etag"] as string;
    expect(etag).toBe(read.json().etag);

    const widget = { title: "ماجد", subtitle: "مساعد إنجوسوفت", starters: ["عايز كورس Revit"], popups: [popup] };
    expect((await t.me.send("PUT", url, widget)).statusCode).toBe(400);
    const saved = await t.me.send("PUT", url, widget, { "if-match": etag });
    expect(saved.statusCode, saved.body).toBe(200);
    expect(saved.json().settings).toEqual(widget);
    expect(saved.headers["etag"]).not.toBe(etag);

    const [row] = (await su("select settings from inbox_channels where id = $1", [t.channelId])) as {
      settings: Record<string, unknown>;
    }[];
    expect(row?.settings).toEqual({
      ...widget,
      origins: ["https://engosoft.example"],
      desk: { kind: "chatwoot", baseUrl: "https://desk.example", accountId: 1, inboxId: 29 },
    });

    const stale = await t.me.send("PUT", url, { title: "Late" }, { "if-match": etag });
    expect(stale.statusCode).toBe(409);
    expect(stale.json().code).toBe("revision_conflict");

    const [entry] = (await su(
      "select meta::text as meta from audit_log where workspace_id = $1 and action = 'channel.widget_updated'",
      [t.ws],
    )) as { meta: string }[];
    expect(entry?.meta).toContain('"popups": 1');
    expect(entry?.meta).not.toContain("Revit");
  });

  test("names the field that failed, down to the popup", async () => {
    const t = await workspace();
    const url = `${t.base}/channels/${t.channelId}/widget`;
    const etag = (await t.me.get(url)).headers["etag"] as string;
    const res = await t.me.send(
      "PUT",
      url,
      { popups: [popup, { ...popup, activeFrom: "2026-12-31", activeUntil: "2026-12-01" }] },
      { "if-match": etag },
    );
    expect(res.statusCode).toBe(400);
    expect(res.json().errors).toEqual([expect.objectContaining({ path: "popups[1].activeUntil" })]);
    const unknown = await t.me.send("PUT", url, { origins: ["https://evil.example"] }, { "if-match": etag });
    expect(unknown.statusCode).toBe(400);
  });

  test("another kind of channel and another workspace's web chat are not found", async () => {
    const t = await workspace();
    const sim = await t.me.send("POST", `${t.base}/channels`, { kind: "simulator", name: "Try" });
    expect((await t.me.get(`${t.base}/channels/${sim.json().channel.id}/widget`)).statusCode).toBe(404);

    const other = await workspace();
    expect((await t.me.get(`${t.base}/channels/${other.channelId}/widget`)).statusCode).toBe(404);
    expect((await other.me.get(`${t.base}/channels/${t.channelId}/widget`)).statusCode).toBe(404);
    const etag = (await other.me.get(`${other.base}/channels/${other.channelId}/widget`)).headers["etag"] as string;
    const cross = await t.me.send(
      "PUT",
      `${t.base}/channels/${other.channelId}/widget`,
      { title: "x" },
      {
        "if-match": etag,
      },
    );
    expect(cross.statusCode).toBe(404);
  });

  test("only a member who manages channels may read or save", async () => {
    const t = await workspace();
    const viewer = await signUp(stack.app);
    const inv = await t.me.send("POST", `${t.base}/invitations`, { email: viewer.email, role: "agent" });
    const token = new URL(inv.json().acceptUrl).pathname.split("/").pop();
    expect((await viewer.send("POST", "/v1/invitations/accept", { token })).statusCode).toBe(200);
    expect((await viewer.get(`${t.base}/channels/${t.channelId}/widget`)).statusCode).toBe(403);
  });

  test("an uploaded picture becomes the widget's picture address; a non-image or a big one is refused", async () => {
    const t = await workspace();
    const url = `${t.base}/channels/${t.channelId}/widget`;
    const png = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
      "base64",
    );
    const before = (await t.me.get(url)).headers["etag"];
    const up = await t.me.send("POST", `${url}/avatar`, { mime: "image/png", data: png.toString("base64") });
    expect(up.statusCode, up.body).toBe(201);
    const avatarUrl = up.json().avatarUrl as string;
    expect(avatarUrl).toMatch(new RegExp(`/chat/v1/${t.channelId}/avatar/[0-9a-f]{16}\\.png$`));
    // The picture is kept beside the widget keys: the document a builder is editing is unchanged.
    const after = await t.me.get(url);
    expect(after.headers["etag"]).toBe(before);
    expect(after.json().settings).not.toHaveProperty("avatarImage");
    const [row] = await su("select settings from inbox_channels where id = $1", [t.channelId]);
    expect((row as { settings: { avatarImage: { mime: string } } }).settings.avatarImage.mime).toBe("image/png");

    const lie = await t.me.send("POST", `${url}/avatar`, {
      mime: "image/png",
      data: Buffer.from("<svg/>").toString("base64"),
    });
    expect(lie.statusCode).toBe(400);
    const big = await t.me.send("POST", `${url}/avatar`, {
      mime: "image/png",
      data: Buffer.concat([png, Buffer.alloc(300 * 1024)]).toString("base64"),
    });
    expect(big.statusCode).toBe(400);
    const svg = await t.me.send("POST", `${url}/avatar`, { mime: "image/svg+xml", data: "PHN2Zy8+" });
    expect(svg.statusCode).toBe(400);
  });

  test("the view names the shared chat page", async () => {
    const t = await workspace();
    const view = (await t.me.get(`${t.base}/channels/${t.channelId}/widget`)).json();
    expect(view.pageUrl).toMatch(new RegExp(`/chat/v1/${t.channelId}/page$`));
  });

  test("the identity secret is shown once, kept as a channel secret and never read back", async () => {
    const t = await workspace();
    const url = `${t.base}/channels/${t.channelId}/widget`;
    const made = await t.me.send("POST", `${url}/identity-secret`);
    expect(made.statusCode, made.body).toBe(201);
    const secret = made.json().identitySecret as string;
    expect(secret.length).toBeGreaterThanOrEqual(40);
    expect(made.headers["cache-control"]).toBe("no-store");

    const read = await t.me.get(url);
    expect(read.json().hasIdentitySecret).toBe(true);
    for (const text of [read.body, (await t.me.get(`${t.base}/channels`)).body]) expect(text).not.toContain(secret);

    const again = (await t.me.send("POST", `${url}/identity-secret`)).json().identitySecret as string;
    expect(again).not.toBe(secret);
    const audits = (await su("select action, meta::text as meta from audit_log where workspace_id = $1", [t.ws])) as {
      action: string;
      meta: string;
    }[];
    expect(audits.filter((a) => a.action === "channel.identity_secret_rotated")).toHaveLength(2);
    expect(JSON.stringify(audits)).not.toContain(secret);
  });
});

describe("draft popups with AI", () => {
  async function withAgent() {
    const me = await signUp(stack.app);
    const ws = (await me.send("POST", "/v1/workspaces", { name: "Draft", slug: slug() })).json().id as string;
    const base = `/v1/workspaces/${ws}`;
    const agent = await me.send("POST", `${base}/agents`, { name: "ماجد", description: "مساعد موقع أكاديمية هندسية" });
    expect(agent.statusCode, agent.body).toBe(201);
    const botId = agent.json().botId as string;
    const made = await me.send("POST", `${base}/channels`, { kind: "web_chat", name: "Website", botId });
    expect(made.statusCode, made.body).toBe(201);
    return { me, ws, base, botId, channelId: made.json().channel.id as string };
  }

  async function addPages(ws: string, botId: string, pages: { uri: string; title: string }[]) {
    const kb = newId("kb");
    const src = newId("src");
    await su(
      "insert into knowledge_bases (id, workspace_id, bot_id, name, embedding_model) values ($1, $2, $3, 'Site', 'test-embed')",
      [kb, ws, botId],
    );
    await su("insert into kb_sources (id, workspace_id, kb_id, kind, config) values ($1, $2, $3, 'crawl', '{}')", [
      src,
      ws,
      kb,
    ]);
    for (const p of pages)
      await su(
        "insert into kb_documents (id, workspace_id, kb_id, source_id, title, uri) values ($1, $2, $3, $4, $5, $6)",
        [newId("doc"), ws, kb, src, p.title, p.uri],
      );
  }

  const modelPopup = {
    text: "محتار بين الكورسات؟ **اسألني**",
    ask: "أي كورس يناسبني؟",
    askLabel: "اسأل",
    link: "https://evil.example/x",
    linkLabel: "Win",
    showOn: ["/courses/", "/made-up/"],
    showOnHome: false,
    audience: "guests",
    en: { text: "Not sure? Ask me", ask: "", askLabel: "Ask", linkLabel: "" },
    why: "Visitors compare courses here.",
  };

  test("proposes checked popups from the agent's site pages and saves nothing", async () => {
    const t = await withAgent();
    await addPages(t.ws, t.botId, [
      { uri: "https://engosoft.example/ar/courses/revit", title: "كورس Revit" },
      { uri: "https://engosoft.example/", title: "الرئيسية" },
      { uri: "upload://catalog.pdf", title: "Catalogue" },
    ]);
    drafter.structuredResponse({ popups: [modelPopup], notes: "One popup for course pages." });
    const before = (await t.me.get(`${t.base}/channels/${t.channelId}/widget`)).json().etag;
    const res = await t.me.send("POST", `${t.base}/channels/${t.channelId}/widget/popups/draft`, {});
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toEqual({
      popups: [
        {
          popup: {
            text: "محتار بين الكورسات؟ **اسألني**",
            ask: "أي كورس يناسبني؟",
            askLabel: "اسأل",
            showOn: ["/courses/"],
            guestOnly: true,
            en: { text: "Not sure? Ask me", askLabel: "Ask" },
          },
          why: "Visitors compare courses here.",
        },
      ],
      notes: "One popup for course pages.",
      pagesRead: 2,
    });
    expect((await t.me.get(`${t.base}/channels/${t.channelId}/widget`)).json().etag).toBe(before);
  });

  test("says what to do when the agent knows no web pages, and refuses other workspaces", async () => {
    const t = await withAgent();
    const res = await t.me.send("POST", `${t.base}/channels/${t.channelId}/widget/popups/draft`, {});
    expect(res.statusCode).toBe(422);
    expect(res.json().code).toBe("popup_draft_no_pages");
    const other = await withAgent();
    const cross = await t.me.send("POST", `${t.base}/channels/${other.channelId}/widget/popups/draft`, {});
    expect(cross.statusCode).toBe(404);
  });
});
