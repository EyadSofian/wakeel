import { randomBytes } from "node:crypto";
import { type HttpRequest, parseMessaging, parseWhatsApp } from "@wakeel/channels";
import { newId } from "@wakeel/contracts";
import { createBot, createDatabase, createWorkspace, type Database, type Keyring } from "@wakeel/db";
import { type StartedTestDatabase, startTestDatabase, superuserQuery } from "@wakeel/db/testing";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { applyBatch, dispatchOutbound } from "../src/pipeline/index";
import { createChannel, getThreadDetail, sendReply } from "../src/store/index";

/**
 * The whole path with a real driver's parser and a recording provider: a webhook body in, a member's
 * reply out, the provider's statuses back, and an agent that cannot answer handing over to people.
 */
let started: StartedTestDatabase;
let db: Database;
const ring: Keyring = { current: { version: 1, key: new Uint8Array(randomBytes(32)) } };
const q = (text: string, values: unknown[] = []) => superuserQuery(started.urls, text, values);
// Rows take their created_at from the database clock, so the fake clock starts at or after the real one.
let clock = new Date(Math.ceil(Date.now() / 60_000) * 60_000 + 60_000);
const now = () => clock;
const later = (minutes: number) => {
  clock = new Date(clock.getTime() + minutes * 60_000);
  return clock;
};

beforeAll(async () => {
  started = await startTestDatabase();
  db = createDatabase({ url: started.urls.rw, maxConnections: 4 });
}, 180_000);

afterAll(async () => {
  await db?.close();
  await started?.stop();
});

async function setup(kind: "whatsapp" | "messenger", withAgent = false) {
  const userId = newId("usr");
  await q("insert into users (id, email, name) values ($1, $2, 'P')", [userId, `${userId}@example.test`]);
  const { workspace } = await createWorkspace(db, {
    name: "P",
    slug: `p-${randomBytes(4).toString("hex")}`,
    ownerUserId: userId,
  });
  const ws = workspace.id;
  const member = ((await q("select id from memberships where workspace_id = $1", [ws])) as { id: string }[])[0]
    ?.id as string;
  const botId = withAgent
    ? (await db.withWorkspace(ws, (tx) => createBot(tx, { name: "Bot", slug: "bot", createdBy: userId }))).id
    : undefined;
  const channel = await db.withWorkspace(ws, (tx) =>
    createChannel(
      tx,
      ring,
      {
        kind,
        name: kind,
        ...(botId ? { botId } : {}),
        settings: kind === "whatsapp" ? { phoneNumberId: "109" } : { accountId: "page-1" },
        secrets: { accessToken: "tok" },
      },
      "https://api.example.test",
    ),
  );
  return { ws, member, channel };
}

const waBody = (messages: object[], statuses: object[] = []) =>
  JSON.stringify({
    object: "whatsapp_business_account",
    entry: [
      {
        changes: [
          {
            field: "messages",
            value: { contacts: [{ wa_id: "201012345678", profile: { name: "مي" } }], messages, statuses },
          },
        ],
      },
    ],
  });

const recorder = (response: { status: number; text: string } | Error) => {
  const calls: HttpRequest[] = [];
  return {
    calls,
    http: () => async (r: HttpRequest) => {
      calls.push(r);
      if (response instanceof Error) throw response;
      return { status: response.status, headers: {}, text: response.text };
    },
  };
};

describe("WhatsApp through the inbox", () => {
  test("a webhook body becomes a thread; a reply is sent; statuses move it to read", async () => {
    const t = await setup("whatsapp");
    const batch = parseWhatsApp(
      waBody([
        {
          id: "wamid.IN1",
          from: "201012345678",
          timestamp: String(Math.floor(clock.getTime() / 1000)),
          type: "text",
          text: { body: "عايز أحجز" },
        },
      ]),
    );
    const applied = await applyBatch(db, {
      workspaceId: t.ws,
      channelId: t.channel.id,
      kind: "whatsapp",
      batch,
      now: now(),
    });
    expect(applied).toMatchObject({ stored: 1, failed: 0, turns: [] });
    expect(applied.events.map((e) => e.type)).toEqual(["message.created", "cycle.opened"]);
    // A replayed body adds nothing.
    expect(
      await applyBatch(db, { workspaceId: t.ws, channelId: t.channel.id, kind: "whatsapp", batch, now: now() }),
    ).toMatchObject({ stored: 0 });

    const threadId = applied.events[0]?.threadId as string;
    const reply = await db.withWorkspace(t.ws, (tx) =>
      sendReply(tx, {
        threadId,
        membershipId: t.member,
        now: later(1),
        request: { clientKey: "key-wa-0001", body: "أهلا بيك", attachmentIds: [], confirmedNewActivity: false },
      }),
    );
    const provider = recorder({ status: 200, text: JSON.stringify({ messages: [{ id: "wamid.OUT1" }] }) });
    const report = await dispatchOutbound(
      { db, keyring: ring, http: provider.http, now, owner: "w1" },
      t.ws,
      reply.outboundId,
    );
    expect(report.outcome).toBe("sent");
    expect(provider.calls[0]?.url).toBe("https://graph.facebook.com/v23.0/109/messages");
    expect(JSON.parse(provider.calls[0]?.body ?? "{}")).toMatchObject({
      to: "201012345678",
      text: { body: "أهلا بيك" },
    });

    const status = (id: string, s: string) => parseWhatsApp(waBody([], [{ id, status: s, timestamp: "1781688000" }]));
    await applyBatch(db, {
      workspaceId: t.ws,
      channelId: t.channel.id,
      kind: "whatsapp",
      batch: status("wamid.OUT1", "read"),
      now: now(),
    });
    await applyBatch(db, {
      workspaceId: t.ws,
      channelId: t.channel.id,
      kind: "whatsapp",
      batch: status("wamid.OUT1", "delivered"),
      now: now(),
    });
    const detail = await db.withWorkspace(t.ws, (tx) =>
      getThreadDetail(tx, threadId, { membershipId: t.member, seeAll: true }, { limit: 50 }, now()),
    );
    expect(detail.messages.find((m) => m.authorType === "member")?.delivery?.state).toBe("read");
    expect(detail.summary).toMatchObject({ handler: "member", contactId: null, displayName: "مي" });
  });

  test("a closed window cancels nothing a member typed: the API refuses it before it is queued", async () => {
    const t = await setup("whatsapp");
    const sent = Math.floor((clock.getTime() - 30 * 3_600_000) / 1000);
    const batch = parseWhatsApp(
      waBody([
        { id: "wamid.OLD", from: "201012345678", timestamp: String(sent), type: "text", text: { body: "قديمة" } },
      ]),
    );
    const applied = await applyBatch(db, {
      workspaceId: t.ws,
      channelId: t.channel.id,
      kind: "whatsapp",
      batch,
      now: now(),
    });
    await expect(
      db.withWorkspace(t.ws, (tx) =>
        sendReply(tx, {
          threadId: applied.events[0]?.threadId as string,
          membershipId: t.member,
          now: now(),
          request: { clientKey: "key-wa-0002", body: "x", attachmentIds: [], confirmedNewActivity: false },
        }),
      ),
    ).rejects.toMatchObject({ code: "window_closed" });
  });

  test("a provider rejection, a retry and an unknown outcome are recorded as such", async () => {
    const t = await setup("whatsapp");
    const batch = parseWhatsApp(
      waBody([
        {
          id: "wamid.IN2",
          from: "201012345678",
          timestamp: String(Math.floor(clock.getTime() / 1000)),
          type: "text",
          text: { body: "hi" },
        },
      ]),
    );
    const applied = await applyBatch(db, {
      workspaceId: t.ws,
      channelId: t.channel.id,
      kind: "whatsapp",
      batch,
      now: now(),
    });
    const threadId = applied.events[0]?.threadId as string;
    const queue = async (key: string) =>
      (
        await db.withWorkspace(t.ws, (tx) =>
          sendReply(tx, {
            threadId,
            membershipId: t.member,
            now: now(),
            request: { clientKey: key, body: key, attachmentIds: [], confirmedNewActivity: false },
          }),
        )
      ).outboundId;
    const stateOf = async (id: string) =>
      (
        (await q("select state, error_code from outbound_messages where id = $1", [id])) as {
          state: string;
          error_code: string | null;
        }[]
      )[0];

    const rejected = await queue("key-reject-1");
    await dispatchOutbound(
      {
        db,
        keyring: ring,
        http: recorder({ status: 400, text: JSON.stringify({ error: { code: 131026, message: "undeliverable" } }) })
          .http,
        now,
        owner: "w",
      },
      t.ws,
      rejected,
    );
    expect(await stateOf(rejected)).toEqual({ state: "failed", error_code: "undeliverable" });

    const busy = await queue("key-busy-001");
    const r = await dispatchOutbound(
      {
        db,
        keyring: ring,
        http: recorder({ status: 429, text: JSON.stringify({ error: { code: 130429 } }) }).http,
        now,
        owner: "w",
      },
      t.ws,
      busy,
    );
    expect(r.outcome).toBe("retry_later");
    expect((await stateOf(busy))?.state).toBe("queued");

    const lost = await queue("key-lost-001");
    await dispatchOutbound(
      { db, keyring: ring, http: recorder(new Error("ECONNRESET")).http, now, owner: "w" },
      t.ws,
      lost,
    );
    expect((await stateOf(lost))?.state).toBe("unknown");
  });
});

describe("Messenger through the inbox", () => {
  test("a message, an echo from the page, and a read watermark", async () => {
    const t = await setup("messenger");
    const body = (messaging: object[]) =>
      JSON.stringify({ object: "page", entry: [{ id: "page-1", time: 1, messaging }] });
    const t0 = clock.getTime();
    const applied = await applyBatch(db, {
      workspaceId: t.ws,
      channelId: t.channel.id,
      kind: "messenger",
      batch: parseMessaging(
        body([
          {
            sender: { id: "psid-1" },
            recipient: { id: "page-1" },
            timestamp: t0,
            message: { mid: "m.in", text: "السلام عليكم" },
          },
        ]),
        "page",
      ),
      now: now(),
    });
    const threadId = applied.events[0]?.threadId as string;
    await db.withWorkspace(t.ws, (tx) =>
      sendReply(tx, {
        threadId,
        membershipId: t.member,
        now: later(1),
        request: { clientKey: "key-ms-0001", body: "وعليكم السلام", attachmentIds: [], confirmedNewActivity: false },
      }),
    );
    const provider = recorder({ status: 200, text: JSON.stringify({ message_id: "m.out" }) });
    const due = ((await q("select id from outbound_messages where thread_id = $1", [threadId])) as { id: string }[])[0]
      ?.id as string;
    await dispatchOutbound({ db, keyring: ring, http: provider.http, now, owner: "w" }, t.ws, due);
    expect(provider.calls[0]?.url).toBe("https://graph.facebook.com/v23.0/page-1/messages");

    await applyBatch(db, {
      workspaceId: t.ws,
      channelId: t.channel.id,
      kind: "messenger",
      batch: parseMessaging(
        body([
          {
            sender: { id: "page-1" },
            recipient: { id: "psid-1" },
            timestamp: later(2).getTime(),
            message: { mid: "m.phone", is_echo: true, text: "رديت من الموبايل" },
          },
          { sender: { id: "psid-1" }, timestamp: later(3).getTime(), read: { watermark: later(0).getTime() } },
        ]),
        "page",
      ),
      now: now(),
    });
    const rows = (await q("select author_type, body from inbox_messages where thread_id = $1 order by seq", [
      threadId,
    ])) as { author_type: string; body: string | null }[];
    expect(rows.map((r) => r.author_type)).toEqual(
      ["customer", "system", "member", "business_app"].filter(
        (x) => x !== "system" || rows.some((r) => r.author_type === "system"),
      ),
    );
    expect(rows.at(-1)).toEqual({ author_type: "business_app", body: "رديت من الموبايل" });
    expect(
      ((await q("select state from outbound_messages where id = $1", [due])) as { state: string }[])[0]?.state,
    ).toBe("read");
  });
});

describe("an agent that cannot answer", () => {
  test("an unpublished agent hands the thread to people with the reason, instead of silence", async () => {
    const t = await setup("whatsapp", true);
    const batch = parseWhatsApp(
      waBody([
        {
          id: "wamid.AG1",
          from: "201012345678",
          timestamp: String(Math.floor(clock.getTime() / 1000)),
          type: "text",
          text: { body: "مرحبا" },
        },
      ]),
    );
    const applied = await applyBatch(db, {
      workspaceId: t.ws,
      channelId: t.channel.id,
      kind: "whatsapp",
      batch,
      now: now(),
    });
    expect(applied.turns).toEqual([]);
    const threadId = applied.events[0]?.threadId as string;
    const detail = await db.withWorkspace(t.ws, (tx) =>
      getThreadDetail(tx, threadId, { membershipId: t.member, seeAll: true }, { limit: 50 }, now()),
    );
    expect(detail.summary).toMatchObject({ handler: "unassigned", aiPaused: true });
    expect(detail.messages.at(-1)).toMatchObject({
      authorType: "system",
      body: "agent_not_published",
    });
    expect(applied.events.map((e) => e.type)).toContain("thread.updated");
  });
});
