import { createHash, randomBytes } from "node:crypto";
import { type HttpRequest, hmacHex, signSiteIdentity } from "@wakeel/channels";
import { newId } from "@wakeel/contracts";
import { createDatabase, createWorkspace, type Database, type Keyring } from "@wakeel/db";
import { type StartedTestDatabase, startTestDatabase, superuserQuery } from "@wakeel/db/testing";
import { claimThread, createChannel, sendReply } from "@wakeel/inbox/store";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { buildChannelsApp } from "../src/server";

/**
 * ADR-114 §2: the public intake. A webhook is verified on its raw body, stored, then answered; a bad
 * signature stores nothing; the website widget gets a token per visitor and sees only its own thread.
 */
let started: StartedTestDatabase;
let db: Database;
let app: ReturnType<typeof buildChannelsApp>;
const ring: Keyring = { current: { version: 1, key: new Uint8Array(randomBytes(32)) } };
const receipts: string[] = [];
const turns: string[] = [];
const q = (text: string, values: unknown[] = []) => superuserQuery(started.urls, text, values);

beforeAll(async () => {
  started = await startTestDatabase();
  db = createDatabase({ url: started.urls.rw, maxConnections: 4 });
  app = buildChannelsApp({
    db,
    keyring: ring,
    enqueueReceipt: async (_ws, id) => void receipts.push(id),
    enqueueTurn: async (id) => void turns.push(id),
    publish: async () => undefined,
    studioOrigin: "https://studio.example.test",
  });
  await app.ready();
}, 180_000);

afterAll(async () => {
  await app?.close();
  await db?.close();
  await started?.stop();
});

async function tenant(
  kind: "whatsapp" | "web_chat",
  settings: Record<string, unknown> = {},
  secrets: Record<string, string> = {},
) {
  const userId = newId("usr");
  await q("insert into users (id, email, name) values ($1, $2, 'C')", [userId, `${userId}@example.test`]);
  const { workspace } = await createWorkspace(db, {
    name: "C",
    slug: `c-${randomBytes(4).toString("hex")}`,
    ownerUserId: userId,
  });
  const member = (
    (await q("select id from memberships where workspace_id = $1", [workspace.id])) as { id: string }[]
  )[0]?.id as string;
  const channel = await db.withWorkspace(workspace.id, (tx) =>
    createChannel(tx, ring, { kind, name: kind, settings: settings as never, secrets }, "https://api.example.test"),
  );
  return { ws: workspace.id, member, channel };
}

describe("provider webhooks", () => {
  const body = JSON.stringify({
    object: "whatsapp_business_account",
    entry: [
      {
        changes: [
          {
            field: "messages",
            value: {
              messages: [
                { id: "wamid.1", from: "201012345678", timestamp: "1781688000", type: "text", text: { body: "مرحبا" } },
              ],
            },
          },
        ],
      },
    ],
  });
  const sign = (secret: string, raw: string) => `sha256=${hmacHex(secret, raw)}`;

  test("a signed body is stored once and answered 200; a replay is answered but not stored again", async () => {
    const t = await tenant("whatsapp", { phoneNumberId: "1" }, { appSecret: "s3cret", verifyToken: "vt" });
    receipts.length = 0;
    const url = `/hooks/whatsapp/v1/${t.channel.id}`;
    const first = await app.inject({
      method: "POST",
      url,
      headers: { "content-type": "application/json", "x-hub-signature-256": sign("s3cret", body) },
      payload: body,
    });
    expect(first.statusCode).toBe(200);
    const again = await app.inject({
      method: "POST",
      url,
      headers: { "content-type": "application/json", "x-hub-signature-256": sign("s3cret", body) },
      payload: body,
    });
    expect(again.statusCode).toBe(200);
    expect(receipts).toHaveLength(1);
    expect(
      (
        (await q("select count(*)::int as n from channel_receipts where channel_id = $1", [t.channel.id])) as {
          n: number;
        }[]
      )[0]?.n,
    ).toBe(1);
  });

  test("a wrong or missing signature is refused and nothing is stored", async () => {
    const t = await tenant("whatsapp", { phoneNumberId: "1" }, { appSecret: "s3cret", verifyToken: "vt" });
    const url = `/hooks/whatsapp/v1/${t.channel.id}`;
    for (const headers of [{ "x-hub-signature-256": sign("wrong", body) }, {}]) {
      const res = await app.inject({
        method: "POST",
        url,
        headers: { "content-type": "application/json", ...headers },
        payload: body,
      });
      expect(res.statusCode).toBe(401);
      expect(res.json()).toMatchObject({ code: "channel_signature_invalid" });
    }
    expect(
      (
        (await q("select count(*)::int as n from channel_receipts where channel_id = $1", [t.channel.id])) as {
          n: number;
        }[]
      )[0]?.n,
    ).toBe(0);
  });

  test("the Meta handshake answers the challenge only for the right token", async () => {
    const t = await tenant("whatsapp", { phoneNumberId: "1" }, { appSecret: "s", verifyToken: "vt-ok" });
    const url = `/hooks/whatsapp/v1/${t.channel.id}`;
    const ok = await app.inject({
      method: "GET",
      url: `${url}?hub.mode=subscribe&hub.verify_token=vt-ok&hub.challenge=777`,
    });
    expect(ok.statusCode).toBe(200);
    expect(ok.body).toBe("777");
    expect(
      (await app.inject({ method: "GET", url: `${url}?hub.mode=subscribe&hub.verify_token=no&hub.challenge=777` }))
        .statusCode,
    ).toBe(401);
  });

  test("an unknown channel, the wrong kind and a paused channel look the same: not found", async () => {
    const t = await tenant("whatsapp", {}, { appSecret: "s" });
    const post = (url: string) =>
      app.inject({ method: "POST", url, headers: { "content-type": "application/json" }, payload: "{}" });
    expect((await post(`/hooks/whatsapp/v1/${newId("chn")}`)).statusCode).toBe(404);
    expect((await post(`/hooks/messenger/v1/${t.channel.id}`)).statusCode).toBe(404);
    await q("update inbox_channels set status = 'paused' where id = $1", [t.channel.id]);
    expect((await post(`/hooks/whatsapp/v1/${t.channel.id}`)).statusCode).toBe(404);
    expect((await post(`/hooks/telegram/v1/${t.channel.id}`)).statusCode).toBe(404);
  });
});

describe("website chat", () => {
  const settings = {
    origins: ["https://shop.example"],
    title: "متجر النور",
    greeting: "أهلا!",
    color: "#0e7c7b",
    language: "ar",
  };
  const headers = (extra: Record<string, string> = {}) => ({
    origin: "https://shop.example",
    "content-type": "application/json",
    ...extra,
  });

  test("the widget is a script for that channel and carries no secret", async () => {
    const t = await tenant("web_chat", settings, { signingKey: "key-canary" });
    const res = await app.inject({ method: "GET", url: `/chat/v1/${t.channel.id}.js` });
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-type"]).toContain("javascript");
    expect(res.body).toContain("متجر النور");
    expect(res.body).not.toContain("canary");
    expect(res.body).not.toContain("innerHTML");
  });

  test("a visitor gets a token, writes, and reads the staff reply; another visitor sees nothing of it", async () => {
    const t = await tenant("web_chat", settings, { signingKey: "key-1" });
    const base = `/chat/v1/${t.channel.id}`;
    const s1 = (
      await app.inject({ method: "POST", url: `${base}/session`, headers: headers(), payload: "{}" })
    ).json() as { token: string; visitorId: string };
    const s2 = (
      await app.inject({ method: "POST", url: `${base}/session`, headers: headers(), payload: "{}" })
    ).json() as { token: string; visitorId: string };
    const auth = (s: { token: string }) => headers({ authorization: `Bearer ${s.token}` });

    const sent = await app.inject({
      method: "POST",
      url: `${base}/messages`,
      headers: auth(s1),
      payload: JSON.stringify({ clientId: "client-0001", text: "مرحبا، عندي سؤال", name: "مي" }),
    });
    expect(sent.statusCode, sent.body).toBe(202);
    // The same client id twice is one message.
    await app.inject({
      method: "POST",
      url: `${base}/messages`,
      headers: auth(s1),
      payload: JSON.stringify({ clientId: "client-0001", text: "مرحبا، عندي سؤال" }),
    });
    const row = ((await q("select id from inbox_threads where channel_id = $1", [t.channel.id])) as { id: string }[])[0]
      ?.id as string;
    expect(
      ((await q("select count(*)::int as n from inbox_messages where thread_id = $1", [row])) as { n: number }[])[0]?.n,
    ).toBe(1);

    await db.withWorkspace(t.ws, (tx) => claimThread(tx, { threadId: row, membershipId: t.member }));
    await db.withWorkspace(t.ws, (tx) =>
      sendReply(tx, {
        threadId: row,
        membershipId: t.member,
        now: new Date(),
        request: { clientKey: "key-web-0001", body: "أهلا بيك يا مي", attachmentIds: [], confirmedNewActivity: false },
      }),
    );

    const read = (await app.inject({ method: "GET", url: `${base}/messages?after=0`, headers: auth(s1) })).json() as {
      messages: { author: string; text: string }[];
      lastSeq: number;
    };
    expect(read.messages.map((m) => [m.author, m.text])).toEqual([
      ["customer", "مرحبا، عندي سؤال"],
      ["member", "أهلا بيك يا مي"],
    ]);
    const none = (await app.inject({ method: "GET", url: `${base}/messages?after=0`, headers: auth(s2) })).json() as {
      messages: unknown[];
    };
    expect(none.messages).toEqual([]);
    expect(
      ((await q("select state from outbound_messages where thread_id = $1", [row])) as { state: string }[])[0]?.state,
    ).toBe("read");
  });

  test("a bad token, an unlisted origin and a made-up channel are refused", async () => {
    const t = await tenant("web_chat", settings, { signingKey: "key-2" });
    const base = `/chat/v1/${t.channel.id}`;
    const payload = JSON.stringify({ clientId: "client-0002", text: "hi" });
    expect(
      (
        await app.inject({
          method: "POST",
          url: `${base}/messages`,
          headers: headers({ authorization: "Bearer nope" }),
          payload,
        })
      ).statusCode,
    ).toBe(401);
    expect(
      (
        await app.inject({
          method: "POST",
          url: `${base}/session`,
          headers: { ...headers(), origin: "https://evil.example" },
          payload: "{}",
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (await app.inject({ method: "POST", url: `/chat/v1/${newId("chn")}/session`, headers: headers(), payload: "{}" }))
        .statusCode,
    ).toBe(404);
  });

  test("the shared chat page fills the window with this channel's chat and nothing else", async () => {
    const t = await tenant("web_chat", { ...settings, title: "</title><script>x</script>" }, { signingKey: "key-p" });
    const res = await app.inject({ method: "GET", url: `/chat/v1/${t.channel.id}/page` });
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-type"]).toContain("text/html");
    expect(res.headers["content-security-policy"]).toContain("script-src 'self'");
    expect(res.body).toContain(`src="/chat/v1/${t.channel.id}.js"`);
    expect(res.body).toContain('data-target="wakeelk-chat"');
    expect(res.body).not.toContain("<script>x</script>");
    expect(res.body).toContain("&lt;/title&gt;");
    expect((await app.inject({ method: "GET", url: `/chat/v1/${newId("chn")}/page` })).statusCode).toBe(404);
  });

  test("the shared page opens a session from the channel's own origin, even with a list of sites", async () => {
    const t = await tenant("web_chat", settings, { signingKey: "key-s" });
    const res = await app.inject({
      method: "POST",
      url: `/chat/v1/${t.channel.id}/session`,
      headers: { "content-type": "application/json", origin: "https://chat.example", "sec-fetch-site": "same-origin" },
      payload: "{}",
    });
    expect(res.statusCode).toBe(200);
    const cross = await app.inject({
      method: "POST",
      url: `/chat/v1/${t.channel.id}/session`,
      headers: { "content-type": "application/json", origin: "https://evil.example", "sec-fetch-site": "cross-site" },
      payload: "{}",
    });
    expect(cross.statusCode).toBe(403);
  });

  // ADR-129: a chat with no allowed websites opens on no website; its own shared page still works.
  test("with no allowed websites, no site can open the chat, but the shared page can", async () => {
    const t = await tenant("web_chat", { ...settings, origins: [] }, { signingKey: "key-closed" });
    const session = (origin: string, site: string) =>
      app.inject({
        method: "POST",
        url: `/chat/v1/${t.channel.id}/session`,
        headers: { "content-type": "application/json", origin, "sec-fetch-site": site },
        payload: "{}",
      });
    const other = await session("https://someone-else.example", "cross-site");
    expect(other.statusCode).toBe(403);
    expect(other.json()).toMatchObject({ code: "web_chat_origin_not_allowed" });
    expect(other.headers["access-control-allow-origin"]).toBeUndefined();
    expect((await session("https://chat.example", "same-origin")).statusCode).toBe(200);
    const preflight = await app.inject({
      method: "OPTIONS",
      url: `/chat/v1/${t.channel.id}/session`,
      headers: { origin: "https://someone-else.example" },
    });
    expect(preflight.headers["access-control-allow-origin"]).toBeUndefined();
  });

  test("an uploaded picture is served from the channel by its hash, and only by it", async () => {
    const png = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
      "base64",
    );
    const t = await tenant(
      "web_chat",
      { ...settings, avatarImage: { hash: "abc123def4567890", mime: "image/png", data: png.toString("base64") } },
      { signingKey: "key-a" },
    );
    const res = await app.inject({ method: "GET", url: `/chat/v1/${t.channel.id}/avatar/abc123def4567890.png` });
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-type"]).toBe("image/png");
    expect(res.headers["cache-control"]).toContain("immutable");
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.rawPayload.equals(png)).toBe(true);
    const stale = await app.inject({ method: "GET", url: `/chat/v1/${t.channel.id}/avatar/0000000000000000.png` });
    expect(stale.statusCode).toBe(404);
  });

  test("another channel's token does not open this one", async () => {
    const a = await tenant("web_chat", settings, { signingKey: "same-key" });
    const b = await tenant("web_chat", settings, { signingKey: "same-key" });
    const token = (
      (
        await app.inject({ method: "POST", url: `/chat/v1/${a.channel.id}/session`, headers: headers(), payload: "{}" })
      ).json() as { token: string }
    ).token;
    const res = await app.inject({
      method: "GET",
      url: `/chat/v1/${b.channel.id}/messages`,
      headers: headers({ authorization: `Bearer ${token}` }),
    });
    expect(res.statusCode).toBe(401);
  });

  test("an empty or oversized message is a validation error, not a stored row", async () => {
    const t = await tenant("web_chat", settings, { signingKey: "key-3" });
    const base = `/chat/v1/${t.channel.id}`;
    const s = (
      await app.inject({ method: "POST", url: `${base}/session`, headers: headers(), payload: "{}" })
    ).json() as { token: string };
    for (const payload of [
      JSON.stringify({ clientId: "client-0003", text: "  " }),
      JSON.stringify({ clientId: "client-0003", text: "x".repeat(4097) }),
      "not json",
    ]) {
      const res = await app.inject({
        method: "POST",
        url: `${base}/messages`,
        headers: headers({ authorization: `Bearer ${s.token}` }),
        payload,
      });
      expect(res.statusCode).toBe(400);
    }
    expect(
      (
        (await q("select count(*)::int as n from inbox_messages where channel_id = $1", [t.channel.id])) as {
          n: number;
        }[]
      )[0]?.n,
    ).toBe(0);
  });
});

describe("website chat with a Chatwoot desk (ADR-123)", () => {
  const IDENTITY_SECRET = "identity-secret-canary-0123456789";
  const desk = { kind: "chatwoot", baseUrl: "https://chat.example.test", accountId: 2, inboxId: 29 };
  const settings = { origins: ["https://engosoft.example"], title: "ماجد", language: "ar", desk };
  const headers = (extra: Record<string, string> = {}) => ({
    origin: "https://engosoft.example",
    "content-type": "application/json",
    ...extra,
  });
  const cw = "https://chat.example.test/api/v1/accounts/2";
  const calls: HttpRequest[] = [];
  const logs: string[] = [];
  let failing = false;
  const contacts = new Map<string, { id: number; identifier: string; custom_attributes: Record<string, unknown> }>();
  const posted: { conversation: number; body: Record<string, unknown> }[] = [];
  const route = (req: HttpRequest): { status: number; body: unknown } => {
    const path = req.url.replace(cw, "");
    const body = req.body ? (JSON.parse(req.body) as Record<string, unknown>) : {};
    if (path.startsWith("/contacts/search")) {
      const q = decodeURIComponent(/q=([^&]*)/.exec(path)?.[1] ?? "");
      return { status: 200, body: { payload: [...contacts.values()].filter((c) => c.identifier === q) } };
    }
    if (req.method === "POST" && path === "/contacts") {
      const id = 100 + contacts.size;
      contacts.set(String(body["identifier"]), {
        id,
        identifier: String(body["identifier"]),
        custom_attributes: (body["custom_attributes"] as Record<string, unknown>) ?? {},
      });
      return { status: 200, body: { payload: { contact: { id } } } };
    }
    if (req.method === "PUT" && /^\/contacts\/\d+$/.test(path)) return { status: 200, body: {} };
    if (/^\/contacts\/\d+\/conversations$/.test(path)) return { status: 200, body: { payload: [] } };
    if (/^\/contacts\/\d+$/.test(path)) {
      const id = Number(path.split("/")[2]);
      return {
        status: 200,
        body: { payload: { id, contact_inboxes: [{ source_id: `src-${id}`, inbox: { id: 29 } }] } },
      };
    }
    if (path === "/conversations")
      return { status: 200, body: { id: 5000 + Number(String(body["source_id"]).slice(4)) } };
    const m = /^\/conversations\/(\d+)\/messages$/.exec(path);
    if (m && req.method === "POST") {
      posted.push({ conversation: Number(m[1]), body });
      return { status: 200, body: { id: posted.length } };
    }
    if (m)
      return {
        status: 200,
        body: {
          payload: [
            { id: 1, content: "عايز دورة HVAC", message_type: 0, sender: { type: "contact" }, created_at: 1 },
            { id: 2, content: "ملاحظة داخلية للفريق", message_type: 1, private: true, created_at: 2 },
            {
              id: 3,
              content: "دورة تكييف",
              message_type: 1,
              content_type: "cards",
              content_attributes: {
                items: [{ title: "دورة تكييف وتبريد", media_url: "https://cdn.example.test/h.png", actions: [] }],
              },
              sender: { type: "agent_bot" },
              created_at: 3,
            },
          ],
        },
      };
    return { status: 404, body: {} };
  };
  let deskApp: ReturnType<typeof buildChannelsApp>;

  beforeAll(async () => {
    deskApp = buildChannelsApp({
      db,
      keyring: ring,
      enqueueReceipt: async () => undefined,
      enqueueTurn: async () => undefined,
      publish: async () => undefined,
      deskHttp: () => async (req) => {
        calls.push(req);
        if (failing) return { status: 503, headers: {}, text: "" };
        const r = route(req);
        return { status: r.status, headers: {}, text: JSON.stringify(r.body) };
      },
      log: (code) => void logs.push(code),
    });
    await deskApp.ready();
  });
  afterAll(async () => {
    await deskApp?.close();
  });

  const deskTenant = () =>
    tenant("web_chat", settings, {
      signingKey: "desk-key",
      chatwootToken: "cw-token-canary",
      identitySecret: IDENTITY_SECRET,
    });
  const session = async (channelId: string, body: unknown = {}, token?: string) =>
    (
      await deskApp.inject({
        method: "POST",
        url: `/chat/v1/${channelId}/session`,
        headers: headers(token ? { authorization: `Bearer ${token}` } : {}),
        payload: JSON.stringify(body),
      })
    ).json() as { token: string; visitorId: string; identified?: boolean };

  test("an anonymous visitor's first message makes a contact and a conversation; the page rides along", async () => {
    const t = await deskTenant();
    const s = await session(t.channel.id);
    expect(s.identified).toBe(false);
    const sent = await deskApp.inject({
      method: "POST",
      url: `/chat/v1/${t.channel.id}/messages`,
      headers: headers({ authorization: `Bearer ${s.token}` }),
      payload: JSON.stringify({
        clientId: "client-desk-01",
        text: "عايز دورة HVAC",
        page: { path: "/shop/hvac", title: "دورة تكييف" },
      }),
    });
    expect(sent.statusCode, sent.body).toBe(202);
    expect(contacts.has(`visitor:${s.visitorId}`)).toBe(true);
    const last = posted.at(-1);
    expect(last?.body).toEqual({
      content: "عايز دورة HVAC",
      message_type: "incoming",
      content_attributes: { page: { path: "/shop/hvac", title: "دورة تكييف" } },
    });
    expect(calls.every((c) => c.headers?.["api_access_token"] === "cw-token-canary")).toBe(true);
    // Nothing goes to the Wakeelk Inbox for a desk channel.
    expect(
      (
        (await q("select count(*)::int as n from inbox_messages where channel_id = $1", [t.channel.id])) as {
          n: number;
        }[]
      )[0]?.n,
    ).toBe(0);

    const token = (sent.json() as { token: string }).token;
    const read = (
      await deskApp.inject({
        method: "GET",
        url: `/chat/v1/${t.channel.id}/messages?after=0`,
        headers: headers({ authorization: `Bearer ${token}` }),
      })
    ).json() as { messages: { id: number; author: string; text: string; cards?: unknown[] }[] };
    expect(read.messages.map((m) => [m.id, m.author])).toEqual([
      [1, "visitor"],
      [3, "bot"],
    ]);
    expect(JSON.stringify(read)).not.toContain("ملاحظة داخلية");
    expect(read.messages[1]?.cards).toEqual([
      { title: "دورة تكييف وتبريد", imageUrl: "https://cdn.example.test/h.png", links: [], replies: [] },
    ]);
  });

  test("a signed site identity links the trainee's contact and sends their attributes", async () => {
    const t = await deskTenant();
    const exp = Math.floor(Date.now() / 1000) + 3600;
    const identity = signSiteIdentity(IDENTITY_SECRET, {
      sub: "odoo:4521",
      name: "م. أحمد",
      email: "ahmed@example.test",
      attributes: { isEnrolled: true },
      exp,
    });
    const anon = await session(t.channel.id);
    const s = await session(t.channel.id, { identity }, anon.token);
    expect(s.identified).toBe(true);
    expect(s.visitorId).toBe(anon.visitorId);
    expect(contacts.get("site:odoo:4521")?.custom_attributes).toEqual({ isEnrolled: true });
  });

  test("a forged identity is ignored with a logged code and no Chatwoot call", async () => {
    const t = await deskTenant();
    calls.length = 0;
    logs.length = 0;
    const forged = signSiteIdentity("not-the-secret-0123456789abcdef", {
      sub: "odoo:1",
      attributes: { isEnrolled: true },
      exp: Math.floor(Date.now() / 1000) + 3600,
    });
    const s = await session(t.channel.id, { identity: forged });
    expect(s.identified).toBe(false);
    expect(calls).toHaveLength(0);
    expect(logs).toEqual(["identity_invalid"]);
    expect(contacts.has("site:odoo:1")).toBe(false);
  });

  test("a tampered token cannot point at another conversation", async () => {
    const t = await deskTenant();
    const s = await session(t.channel.id);
    const [payload, sig] = s.token.split(".") as [string, string];
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as Record<string, unknown>;
    const forged = `${Buffer.from(JSON.stringify({ ...data, d: { contact: 1, conversation: 7 } })).toString("base64url")}.${sig}`;
    const res = await deskApp.inject({
      method: "GET",
      url: `/chat/v1/${t.channel.id}/messages`,
      headers: headers({ authorization: `Bearer ${forged}` }),
    });
    expect(res.statusCode).toBe(401);
  });

  test("when Chatwoot fails the visitor gets channel_desk_failed, and the log has no secret", async () => {
    const t = await deskTenant();
    const s = await session(t.channel.id);
    failing = true;
    logs.length = 0;
    const res = await deskApp.inject({
      method: "POST",
      url: `/chat/v1/${t.channel.id}/messages`,
      headers: headers({ authorization: `Bearer ${s.token}` }),
      payload: JSON.stringify({ clientId: "client-desk-02", text: "مرحبا" }),
    });
    failing = false;
    expect(res.statusCode).toBe(502);
    expect((res.json() as { code: string }).code).toBe("channel_desk_failed");
    expect(logs).toEqual(["desk_failed"]);
    expect(res.body).not.toContain("cw-token-canary");
  });
});

describe("the widget preview page (ADR-124 §3)", () => {
  test("is static, runs only its own script and may be framed by the Studio alone", async () => {
    const res = await app.inject({ method: "GET", url: "/chat/v1/preview.html" });
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-type"]).toContain("text/html");
    const csp = String(res.headers["content-security-policy"]);
    expect(csp).toContain("default-src 'none'");
    expect(csp).toContain("frame-ancestors https://studio.example.test");
    expect(csp).not.toContain("connect-src");
    const script = /<script>([\s\S]*)<\/script>/.exec(res.body)?.[1] ?? "";
    const hash = createHash("sha256").update(script).digest("base64");
    expect(csp).toContain(`script-src 'sha256-${hash}'`);
  });
});
