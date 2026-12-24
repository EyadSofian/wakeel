import { randomBytes } from "node:crypto";
import { type DownloadPort, DownloadTooLarge, type HttpRequest, parseMessaging, parseWhatsApp } from "@wakeel/channels";
import { newId } from "@wakeel/contracts";
import { createBot, createDatabase, createWorkspace, type Database, type Keyring, memoryObjectStore } from "@wakeel/db";
import { type StartedTestDatabase, startTestDatabase, superuserQuery } from "@wakeel/db/testing";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import {
  applyBatch,
  dispatchOutbound,
  type MediaDeps,
  processMedia,
  releaseThread,
  removeUnusedFiles,
} from "../src/pipeline/index";
import {
  completeUpload,
  createChannel,
  createUpload,
  getThreadDetail,
  getUpload,
  readWebChat,
  sendReply,
} from "../src/store/index";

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
const objects = memoryObjectStore();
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
      { db, keyring: ring, http: provider.http, now, owner: "w1", objectStore: objects },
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
    expect(detail.summary).toMatchObject({
      handler: "member",
      contactId: expect.stringMatching(/^ct_/),
      displayName: "مي",
    });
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
        objectStore: objects,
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
        objectStore: objects,
      },
      t.ws,
      busy,
    );
    expect(r.outcome).toBe("retry_later");
    expect((await stateOf(busy))?.state).toBe("queued");

    const lost = await queue("key-lost-001");
    await dispatchOutbound(
      { db, keyring: ring, http: recorder(new Error("ECONNRESET")).http, now, owner: "w", objectStore: objects },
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
    await dispatchOutbound(
      { db, keyring: ring, http: provider.http, now, owner: "w", objectStore: objects },
      t.ws,
      due,
    );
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

describe("a customer's file (ADR-133 §1 and §3)", () => {
  const sentAt = () => String(Math.floor(clock.getTime() / 1000));
  const image = (id: string, caption?: string) => ({
    id,
    from: "201012345678",
    timestamp: sentAt(),
    type: "image",
    image: { id: `media-${id}`, mime_type: "image/jpeg", ...(caption ? { caption } : {}) },
  });
  const text = (id: string, body: string) => ({
    id,
    from: "201012345678",
    timestamp: sentAt(),
    type: "text",
    text: { body },
  });
  const receive = (t: Awaited<ReturnType<typeof setup>>, messages: object[]) =>
    applyBatch(db, {
      workspaceId: t.ws,
      channelId: t.channel.id,
      kind: "whatsapp",
      batch: parseWhatsApp(waBody(messages)),
      now: now(),
    });
  const link = { status: 200, headers: {}, text: JSON.stringify({ url: "https://lookaside.fbsbx.com/x" }) };
  function deps(over: Partial<MediaDeps> = {}) {
    const read: string[] = [];
    const file: DownloadPort = async () => ({
      status: 200,
      mimeType: "image/jpeg",
      bytes: new Uint8Array([1, 2, 3]),
    });
    const made: MediaDeps = {
      db,
      keyring: ring,
      objectStore: objects,
      http: () => async () => link,
      download: () => file,
      understand: async ({ kind }) => {
        read.push(kind);
        return "إيصال بمبلغ 500 جنيه";
      },
      now,
      ...over,
    };
    return { made, read };
  }
  const row = async (id: string | undefined) =>
    (
      (await q("select status, error_code, understanding, size_bytes, file_id from inbox_attachments where id = $1", [
        id,
      ])) as Record<string, unknown>[]
    )[0];
  /** An agent with something published, so a forwarded message becomes a turn. */
  async function withLiveAgent() {
    const t = await setup("whatsapp", true);
    await publishAgent(t.ws, t.channel.id);
    return t;
  }
  async function publishAgent(ws: string, channelId: string) {
    const [bot] = (await q("select bot_id from inbox_channels where id = $1", [channelId])) as { bot_id: string }[];
    const ver = newId("ver");
    await q(
      `insert into bot_versions (id, workspace_id, bot_id, number, label, definition, definition_hash)
       values ($1, $2, $3, 1, 'v1', '{}', repeat('a', 64))`,
      [ver, ws, bot?.bot_id],
    );
    await q("update bots set published_version_id = $1 where id = $2", [ver, bot?.bot_id]);
  }
  const forwarded = async (ws: string) =>
    (
      (await q("select payload from messages where workspace_id = $1 and direction = 'in' order by seq", [ws])) as {
        payload: { text?: string };
      }[]
    ).map((r) => r.payload.text);

  test("a picture is stored, read, and given to the agent before the text that followed it", async () => {
    const t = await withLiveAgent();
    const first = await receive(t, [image("wamid.P1", "ده الإيصال")]);
    const second = await receive(t, [text("wamid.P2", "كده تمام؟")]);
    expect([first.turns, second.turns]).toEqual([[], []]);
    expect(first.media).toHaveLength(1);

    const { made, read } = deps();
    const report = await processMedia(made, t.ws, first.media[0] as string);
    expect(report).toMatchObject({ outcome: "stored" });
    expect(report.turns).toHaveLength(1);
    expect(read).toEqual(["image"]);
    expect(await row(first.media[0])).toMatchObject({ status: "stored", understanding: "إيصال بمبلغ 500 جنيه" });
    const texts = await forwarded(t.ws);
    expect(texts[0]).toContain("إيصال بمبلغ 500 جنيه");
    expect(texts[0]).toContain("it proves nothing by itself");
    expect(texts[0]).toContain("ده الإيصال");
    expect(texts[1]).toBe("كده تمام؟");
    // A second run of the same job finds nothing to do.
    expect(await processMedia(made, t.ws, first.media[0] as string)).toMatchObject({ outcome: "skipped" });
  });

  test("a file that never arrives does not hold the agent for more than three minutes", async () => {
    const t = await withLiveAgent();
    const applied = await receive(t, [image("wamid.H1")]);
    const [msg] = (await q("select thread_id from inbox_messages where workspace_id = $1", [t.ws])) as {
      thread_id: string;
    }[];
    const thread = msg?.thread_id as string;
    expect((await releaseThread({ db, now }, t.ws, thread)).turns).toEqual([]);
    later(4);
    expect((await releaseThread({ db, now }, t.ws, thread)).turns).toHaveLength(1);
    expect((await forwarded(t.ws))[0]).toContain("could not be opened");
    expect(applied.media).toHaveLength(1);
  });

  test("the sweep finds a file whose job was lost and a hold that ran out", async () => {
    const t = await withLiveAgent();
    const { media } = await receive(t, [image("wamid.D1")]);
    const mine = <R extends { workspaceId: string }>(rows: R[]) => rows.filter((r) => r.workspaceId === t.ws);
    expect(mine(await db.lookup.inboxMediaDue(500))).toEqual([{ attachmentId: media[0], workspaceId: t.ws }]);
    expect(mine(await db.lookup.inboxHoldsDue(500))).toEqual([]);
    await q("update inbox_messages set agent_hold_until = now() - interval '1 second' where workspace_id = $1", [t.ws]);
    expect(mine(await db.lookup.inboxHoldsDue(500))).toHaveLength(1);
  });

  test("a busy provider is tried again, then given up with a reason; the agent still answers", async () => {
    const t = await withLiveAgent();
    const { media } = await receive(t, [image("wamid.F1")]);
    const { made } = deps({ http: () => async () => ({ status: 503, headers: {}, text: "{}" }) });
    expect(await processMedia(made, t.ws, media[0] as string)).toMatchObject({ outcome: "retry_later", turns: [] });
    expect(await processMedia(made, t.ws, media[0] as string)).toMatchObject({ outcome: "skipped" });
    later(1);
    await processMedia(made, t.ws, media[0] as string);
    later(1);
    const last = await processMedia(made, t.ws, media[0] as string);
    expect(last.outcome).toBe("failed");
    expect(last.turns).toHaveLength(1);
    expect(await row(media[0])).toMatchObject({ status: "failed", error_code: "unavailable" });
  });

  test("a file past the limit is marked too large and not tried again", async () => {
    const t = await setup("whatsapp");
    const { media } = await receive(t, [image("wamid.L1")]);
    const { made, read } = deps({
      download: () => async () => {
        throw new DownloadTooLarge();
      },
    });
    expect(await processMedia(made, t.ws, media[0] as string)).toMatchObject({ outcome: "failed" });
    expect(await row(media[0])).toMatchObject({ status: "too_large" });
    expect(read).toEqual([]);
  });

  test("nobody pays to read a file when no agent waits for it", async () => {
    const t = await setup("whatsapp");
    const { media } = await receive(t, [image("wamid.N1")]);
    const { made, read } = deps();
    expect(await processMedia(made, t.ws, media[0] as string)).toMatchObject({ outcome: "stored", turns: [] });
    expect(read).toEqual([]);
  });

  test("the cleanup removes an upload nobody sent and keeps a customer's file", async () => {
    const t = await setup("whatsapp");
    const { media } = await receive(t, [image("wamid.C1")]);
    await processMedia(deps().made, t.ws, media[0] as string);
    const kept = await row(media[0]);
    const [thread] = (await q("select id from inbox_threads where workspace_id = $1", [t.ws])) as { id: string }[];
    const made = await db.withWorkspace(t.ws, (tx) =>
      createUpload(tx, {
        workspaceId: t.ws,
        threadId: thread?.id as string,
        membershipId: t.member,
        userId: null,
        request: { fileName: "a.jpg", mimeType: "image/jpeg", sizeBytes: 3 },
        now: now(),
      }),
    );
    await objects.put(made.file.key, new Uint8Array([1]), "image/jpeg");
    await q("update files set created_at = now() - interval '2 days' where workspace_id = $1", [t.ws]);
    await removeUnusedFiles({ db, objectStore: objects }, new Date());
    const left = (await q("select id from files where workspace_id = $1", [t.ws])) as { id: string }[];
    expect(left.map((f) => f.id)).toEqual([kept?.["file_id"]]);
    expect(await objects.head(made.file.key)).toBeFalsy();
  });

  test("a member's file is sent as a signed link", async () => {
    const t = await setup("whatsapp");
    await receive(t, [text("wamid.S1", "hi")]);
    const [thread] = (await q("select id from inbox_threads where workspace_id = $1", [t.ws])) as { id: string }[];
    const threadId = thread?.id as string;
    const sent = await db.withWorkspace(t.ws, async (tx) => {
      const { attachment } = await createUpload(tx, {
        workspaceId: t.ws,
        threadId,
        membershipId: t.member,
        userId: null,
        request: { fileName: "offer.pdf", mimeType: "application/pdf", sizeBytes: 3 },
        now: now(),
      });
      await completeUpload(tx, (await getUpload(tx, attachment.id, t.member)).row);
      return sendReply(tx, {
        threadId,
        membershipId: t.member,
        now: now(),
        request: {
          clientKey: "key-pdf-0001",
          body: "العرض",
          attachmentIds: [attachment.id],
          confirmedNewActivity: true,
        },
      });
    });
    const provider = recorder({ status: 200, text: JSON.stringify({ messages: [{ id: "wamid.OUT9" }] }) });
    await dispatchOutbound(
      { db, keyring: ring, http: provider.http, now, owner: "w", objectStore: objects },
      t.ws,
      sent.outboundId,
    );
    const body = JSON.parse(provider.calls[0]?.body ?? "{}");
    expect(body).toMatchObject({ type: "document", document: { filename: "offer.pdf", caption: "العرض" } });
    expect(body.document.link).toMatch(/^\w+:/);
    // The website chat reads the same message as a named, signed link; unsigned, it keeps the name.
    const visitor = { channelId: t.channel.id, visitorId: "201012345678", afterSeq: 1 };
    const shown = await db.withWorkspace(t.ws, (tx) =>
      readWebChat(tx, visitor, async (_key, name) => `https://files.example.test/${name}?signed`),
    );
    expect(shown.messages).toMatchObject([
      { text: "العرض", files: [{ name: "offer.pdf", url: "https://files.example.test/offer.pdf?signed" }] },
    ]);
    const unsigned = await db.withWorkspace(t.ws, (tx) => readWebChat(tx, visitor));
    expect(unsigned.messages[0]?.text).toBe("العرض\noffer.pdf");
  });
});
