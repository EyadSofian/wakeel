import { randomBytes } from "node:crypto";
import { hmacHex } from "@wakeel/channels";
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
    ).toBe(401);
    expect(
      (await app.inject({ method: "POST", url: `/chat/v1/${newId("chn")}/session`, headers: headers(), payload: "{}" }))
        .statusCode,
    ).toBe(404);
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
