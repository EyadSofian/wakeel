import { randomBytes } from "node:crypto";
import { newId } from "@wakeel/contracts";
import {
  conversationTranscript,
  createBot,
  createDatabase,
  createWorkspace,
  type Database,
  type Keyring,
  sql,
} from "@wakeel/db";
import { type StartedTestDatabase, startTestDatabase, superuserQuery } from "@wakeel/db/testing";
import { normalizeArabic } from "@wakeel/retrieval/arabic";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { readTemplate, revalidateSend, type TemplateFields } from "../src/index";
import * as store from "../src/store/index";
import {
  addNote,
  applyProviderStatus,
  assertThreadVisible,
  assignThread,
  claimThread,
  completeUpload,
  consumeAgentOutput,
  createChannel,
  createContact,
  createUpload,
  finishOutbound,
  getChannelRow,
  getThreadDetail,
  getUpload,
  inboxCounts,
  insertAttachments,
  leaseOutbound,
  listChannelTemplates,
  listContacts,
  listThreads,
  openChannelSecrets,
  recordInbound,
  resolveThread,
  retryOutbound,
  saveTemplates,
  sendContextOf,
  sendReply,
  sendTemplate,
  snoozeThread,
  storeReceipt,
  wakeThread,
} from "../src/store/index";

/**
 * The inbox store against real Postgres (CLAUDE.md §7): the whole path from a customer message to a
 * member's reply and its delivery, the idempotency and fencing the design promises, and that no
 * table is visible across workspaces.
 */
let started: StartedTestDatabase;
let db: Database;
/** A superuser read or write that skips RLS, to set up and inspect what is stored. */
const bare = {
  query: async (text: string, values: unknown[] = []) => ({
    // biome-ignore lint/suspicious/noExplicitAny: a test helper that reads arbitrary columns
    rows: (await superuserQuery(started.urls, text, values)) as any[],
  }),
};
const ring: Keyring = { current: { version: 1, key: new Uint8Array(randomBytes(32)) } };
// Rows take their created_at from the database clock, so the fake clock starts at or after the real one.
const now = new Date(Math.ceil(Date.now() / 60_000) * 60_000 + 60_000);
const at = (minutes: number) => new Date(now.getTime() + minutes * 60_000);

beforeAll(async () => {
  started = await startTestDatabase();
  db = createDatabase({ url: started.urls.rw, maxConnections: 4 });
}, 180_000);

afterAll(async () => {
  await db?.close();
  await started?.stop();
});

async function tenant(withAgent = false) {
  const userId = newId("usr");
  await bare.query("insert into users (id, email, name) values ($1, $2, 'Inbox')", [userId, `${userId}@example.test`]);
  const { workspace } = await createWorkspace(db, {
    name: "Inbox",
    slug: `inbox-${randomBytes(4).toString("hex")}`,
    ownerUserId: userId,
  });
  const ws = workspace.id;
  const owner = (await bare.query("select id from memberships where workspace_id = $1", [ws])).rows[0].id as string;
  const agentUser = newId("usr");
  await bare.query("insert into users (id, email, name) values ($1, $2, 'Agent')", [
    agentUser,
    `${agentUser}@example.test`,
  ]);
  const agent = newId("mem");
  await bare.query("insert into memberships (id, workspace_id, user_id, role) values ($1, $2, $3, 'agent')", [
    agent,
    ws,
    agentUser,
  ]);
  const botId = withAgent
    ? (await db.withWorkspace(ws, (tx) => createBot(tx, { name: "Bot", slug: "bot", createdBy: userId }))).id
    : undefined;
  const channel = await db.withWorkspace(ws, (tx) =>
    createChannel(
      tx,
      ring,
      {
        kind: "web_chat",
        name: "Site chat",
        ...(botId ? { botId } : {}),
        settings: { origins: ["https://example.test"] },
        secrets: { signingKey: "super-secret-canary" },
      },
      "https://api.example.test",
    ),
  );
  return { ws, owner, agent, userId, botId, channel };
}
type Tenant = Awaited<ReturnType<typeof tenant>>;

interface Customer {
  externalId: string;
  name?: string;
  phone?: string;
}
const customer = (n = 1): Customer => ({ externalId: `visitor-${n}`, name: "مي أحمد", phone: "+201012345678" });
const inbound = (t: Tenant, body: string, id: string, minutes = 0, from: Customer = customer()) =>
  db.withWorkspace(t.ws, (tx) =>
    recordInbound(tx, {
      channelId: t.channel.id,
      from,
      message: { providerMessageId: id, kind: "text", body, sentAt: at(minutes) },
      now: at(minutes),
    }),
  );
const viewer = (t: Tenant, who: "owner" | "agent" = "owner") => ({
  membershipId: who === "owner" ? t.owner : t.agent,
  seeAll: who === "owner",
});

describe("channels", () => {
  test("secrets are sealed, never listed, and open to the same value", async () => {
    const t = await tenant();
    expect(t.channel).toMatchObject({ hasSecrets: true, kind: "web_chat" });
    expect(JSON.stringify(t.channel)).not.toContain("canary");
    const raw = (
      await bare.query("select secrets_ciphertext::text as c from inbox_channels where id = $1", [t.channel.id])
    ).rows[0].c;
    expect(raw).not.toContain("canary");
    const opened = await db.withWorkspace(t.ws, async (tx) =>
      openChannelSecrets(tx, ring, await getChannelRow(tx, t.channel.id)),
    );
    expect(opened).toEqual({ signingKey: "super-secret-canary" });
  });

  test("a channel with an agent gets one internal Bridge connection with no webhook", async () => {
    const t = await tenant(true);
    expect(t.channel.bridgeConnectionId).toMatch(/^conn_/);
    const row = (
      await bare.query("select kind, webhook_url from bridge_connections where id = $1", [t.channel.bridgeConnectionId])
    ).rows[0];
    expect(row).toEqual({ kind: "inbox", webhook_url: null });
  });
});

describe("a customer message", () => {
  test("opens a thread and a cycle, and a replay is a no-op", async () => {
    const t = await tenant();
    const first = await inbound(t, "مرحبا، عايز أسأل عن الكورس", "wamid.1");
    expect(first).toMatchObject({ duplicate: false, openedCycle: true, seq: 1, forwardToAgent: false });
    expect(first.cycle).toMatchObject({ handler: "unassigned", status: "open" });

    const replay = await inbound(t, "مرحبا، عايز أسأل عن الكورس", "wamid.1");
    expect(replay).toMatchObject({ duplicate: true, messageId: first.messageId, seq: 1 });
    const n = (await bare.query("select count(*)::int as n from inbox_messages where thread_id = $1", [first.threadId]))
      .rows[0].n;
    expect(n).toBe(1);

    const second = await inbound(t, "وكمان السعر؟", "wamid.2", 1);
    expect(second).toMatchObject({ openedCycle: false, seq: 2, cycleId: first.cycleId });
  });

  test("the same customer on the same channel is one thread; another customer is another", async () => {
    const t = await tenant();
    const a = await inbound(t, "hi", "m1");
    const b = await inbound(t, "again", "m2", 1);
    const c = await inbound(t, "hello", "m3", 2, customer(2));
    expect(b.threadId).toBe(a.threadId);
    expect(c.threadId).not.toBe(a.threadId);
  });

  test("a contact is matched by the provider's exact phone number, never by name", async () => {
    const t = await tenant();
    const contact = await db.withWorkspace(t.ws, (tx) =>
      createContact(tx, { displayName: "مي أحمد", phone: "+20 101 234 5678", language: "ar", customFields: {} }),
    );
    const byPhone = await inbound(t, "hi", "m1");
    expect(byPhone.contactId).toBe(contact.id);
    const sameNameOtherPhone = await inbound(t, "hi", "m2", 0, {
      externalId: "v9",
      name: "مي أحمد",
      phone: "+201099999999",
    });
    // Their own contact (ADR-134), not the one that shares the name.
    expect(sameNameOtherPhone.contactId).not.toBe(contact.id);
  });

  test("a STOP message opts the contact out of this channel kind", async () => {
    const t = await tenant();
    const contact = await db.withWorkspace(t.ws, (tx) =>
      createContact(tx, { displayName: "Sara", phone: "+201012345678", language: "en", customFields: {} }),
    );
    const r = await inbound(t, "STOP", "m1");
    expect(r.optedOut).toBe(true);
    const row = await db.withWorkspace(t.ws, (tx) => store.getContact(tx, contact.id));
    expect(row.consent).toEqual({ web_chat: "opted_out" });
  });
});

describe("working a thread", () => {
  test("claim, reply, delivery, and a failed send that can be retried", async () => {
    const t = await tenant();
    const msg = await inbound(t, "عايز أحجز", "m1");
    await db.withWorkspace(t.ws, (tx) => claimThread(tx, { threadId: msg.threadId, membershipId: t.agent }));

    const reply = await db.withWorkspace(t.ws, (tx) =>
      sendReply(tx, {
        threadId: msg.threadId,
        membershipId: t.agent,
        now: at(1),
        request: {
          clientKey: "key-0001-a",
          body: "أهلا بيك",
          attachmentIds: [],
          confirmedNewActivity: false,
          seenSeq: 1,
        },
      }),
    );
    // The claim wrote a system line (seq 2), so the reply is seq 3.
    expect(reply).toMatchObject({ replayed: false, seq: 3 });
    // The same client key is the same send.
    const again = await db.withWorkspace(t.ws, (tx) =>
      sendReply(tx, {
        threadId: msg.threadId,
        membershipId: t.agent,
        now: at(2),
        request: { clientKey: "key-0001-a", body: "أهلا بيك", attachmentIds: [], confirmedNewActivity: false },
      }),
    );
    expect(again).toMatchObject({ replayed: true, outboundId: reply.outboundId });

    const due = await db.withWorkspace(t.ws, (tx) => leaseOutbound(tx, reply.outboundId, "w1", at(2)));
    expect(due).not.toBeNull();
    const ctx = await db.withWorkspace(t.ws, (tx) => sendContextOf(tx, due!, at(2)));
    expect(revalidateSend(ctx)).toBeNull();
    expect(
      await db.withWorkspace(t.ws, (tx) =>
        finishOutbound(tx, reply.outboundId, due!.epoch, { kind: "sent", providerMessageId: "prov-1" }, at(2)),
      ),
    ).toBe(true);

    // A late "delivered", then an out-of-order "sent", then a status for a message we never sent.
    const chan = t.channel.id;
    await db.withWorkspace(t.ws, (tx) =>
      applyProviderStatus(tx, { channelId: chan, providerMessageId: "prov-1", state: "delivered" }),
    );
    const stale = await db.withWorkspace(t.ws, (tx) =>
      applyProviderStatus(tx, { channelId: chan, providerMessageId: "prov-1", state: "sent" }),
    );
    expect(stale?.state).toBe("delivered");
    expect(
      await db.withWorkspace(t.ws, (tx) =>
        applyProviderStatus(tx, { channelId: chan, providerMessageId: "unknown", state: "read" }),
      ),
    ).toBeNull();

    const detail = await db.withWorkspace(t.ws, (tx) =>
      getThreadDetail(tx, msg.threadId, viewer(t), { limit: 50 }, at(3)),
    );
    expect(detail.messages.map((m) => [m.seq, m.authorType, m.delivery?.state ?? null])).toEqual([
      [1, "customer", null],
      [2, "system", null],
      [3, "member", "delivered"],
    ]);
  });

  test("on Messenger a person can still reply between 24 hours and 7 days, under the human agent tag", async () => {
    const t = await tenant();
    const msg = await inbound(t, "hi", "m1");
    await bare.query("update inbox_channels set kind = 'messenger' where id = $1", [t.channel.id]);
    const send = (key: string, hours: number) =>
      db.withWorkspace(t.ws, (tx) =>
        sendReply(tx, {
          threadId: msg.threadId,
          membershipId: t.owner,
          request: { clientKey: key, body: "Still here", attachmentIds: [], confirmedNewActivity: true },
          now: at(hours * 60),
        }),
      );
    const late = await send("client-key-1", 30);
    const due = await db.withWorkspace(t.ws, (tx) => leaseOutbound(tx, late.outboundId, "w1", at(30 * 60)));
    const ctx = await db.withWorkspace(t.ws, (tx) => sendContextOf(tx, due!, at(30 * 60)));
    expect(ctx).toMatchObject({ window: "tag", usesAgentTag: true });
    expect(revalidateSend(ctx)).toBeNull();
    await expect(send("client-key-2", 24 * 7 + 1)).rejects.toMatchObject({ code: "window_closed" });
  });

  test("a file that was not uploaded here is refused, and nothing is sent", async () => {
    const t = await tenant();
    const msg = await inbound(t, "hi", "m1");
    await expect(
      db.withWorkspace(t.ws, (tx) =>
        sendReply(tx, {
          threadId: msg.threadId,
          membershipId: t.owner,
          request: {
            clientKey: "key-files-1",
            body: "see this",
            attachmentIds: [newId("iatt")],
            confirmedNewActivity: false,
          },
          now: at(1),
        }),
      ),
    ).rejects.toMatchObject({ code: "validation_failed" });
    const sent = await bare.query("select id from outbound_messages where workspace_id = $1", [t.ws]);
    expect(sent.rows).toEqual([]);
  });

  test("a lost lease writes nothing, and an unknown send needs confirmation to retry", async () => {
    const t = await tenant();
    const msg = await inbound(t, "hi", "m1");
    await db.withWorkspace(t.ws, (tx) => claimThread(tx, { threadId: msg.threadId, membershipId: t.owner }));
    const reply = await db.withWorkspace(t.ws, (tx) =>
      sendReply(tx, {
        threadId: msg.threadId,
        membershipId: t.owner,
        now: at(1),
        request: { clientKey: "key-0002-b", body: "hello", attachmentIds: [], confirmedNewActivity: false },
      }),
    );
    const first = await db.withWorkspace(t.ws, (tx) => leaseOutbound(tx, reply.outboundId, "w1", at(2)));
    // A second worker cannot take a live lease, but can once it expires, and then the first is fenced.
    expect(await db.withWorkspace(t.ws, (tx) => leaseOutbound(tx, reply.outboundId, "w2", at(2)))).toBeNull();
    const second = await db.withWorkspace(t.ws, (tx) => leaseOutbound(tx, reply.outboundId, "w2", at(10)));
    expect(second?.epoch).toBe((first?.epoch ?? 0) + 1);
    expect(
      await db.withWorkspace(t.ws, (tx) =>
        finishOutbound(tx, reply.outboundId, first!.epoch, { kind: "sent", providerMessageId: "late" }, at(10)),
      ),
    ).toBe(false);

    await db.withWorkspace(t.ws, (tx) =>
      finishOutbound(tx, reply.outboundId, second!.epoch, { kind: "unknown", detail: "timeout" }, at(11)),
    );
    await expect(
      db.withWorkspace(t.ws, (tx) => retryOutbound(tx, reply.outboundId, false, at(12))),
    ).rejects.toMatchObject({
      code: "send_unknown_needs_confirmation",
    });
    await db.withWorkspace(t.ws, (tx) => retryOutbound(tx, reply.outboundId, true, at(12)));
    expect(await db.withWorkspace(t.ws, (tx) => leaseOutbound(tx, reply.outboundId, "w3", at(12)))).not.toBeNull();
  });

  test("retry_later backs off, then gives up as failed", async () => {
    const t = await tenant();
    const msg = await inbound(t, "hi", "m1");
    const reply = await db.withWorkspace(t.ws, (tx) =>
      sendReply(tx, {
        threadId: msg.threadId,
        membershipId: t.owner,
        now: at(1),
        request: { clientKey: "key-0003-c", body: "x", attachmentIds: [], confirmedNewActivity: false },
      }),
    );
    let clock = 2;
    const states: string[] = [];
    for (let i = 0; i < 4; i++) {
      const due = await db.withWorkspace(t.ws, (tx) => leaseOutbound(tx, reply.outboundId, "w", at(clock)));
      expect(due).not.toBeNull();
      await db.withWorkspace(t.ws, (tx) =>
        finishOutbound(
          tx,
          reply.outboundId,
          due!.epoch,
          { kind: "retry_later", code: "rate_limited", detail: "429" },
          at(clock),
        ),
      );
      states.push(
        (await bare.query("select state from outbound_messages where id = $1", [reply.outboundId])).rows[0].state,
      );
      clock += 5;
    }
    expect(states).toEqual(["queued", "queued", "queued", "failed"]);
  });

  test("a reply that follows new activity warns once, and sends when confirmed", async () => {
    const t = await tenant();
    const msg = await inbound(t, "hi", "m1");
    await inbound(t, "wait, one more thing", "m2", 1);
    const attempt = (confirmed: boolean) =>
      db.withWorkspace(t.ws, (tx) =>
        sendReply(tx, {
          threadId: msg.threadId,
          membershipId: t.agent,
          now: at(2),
          request: {
            clientKey: confirmed ? "key-0004-ok" : "key-0004-no",
            body: "hi!",
            attachmentIds: [],
            confirmedNewActivity: confirmed,
            seenSeq: 1,
          },
        }),
      );
    await expect(attempt(false)).rejects.toMatchObject({ code: "new_activity_since_open" });
    await expect(attempt(true)).resolves.toMatchObject({ replayed: false });
  });

  test("notes are staff-only: they are never an outbound message", async () => {
    const t = await tenant();
    const msg = await inbound(t, "hi", "m1");
    await db.withWorkspace(t.ws, (tx) =>
      addNote(tx, { threadId: msg.threadId, membershipId: t.agent, body: "VIP, call back", mentions: [t.owner] }),
    );
    const out = (
      await bare.query("select count(*)::int as n from outbound_messages where thread_id = $1", [msg.threadId])
    ).rows[0].n;
    expect(out).toBe(0);
    const detail = await db.withWorkspace(t.ws, (tx) =>
      getThreadDetail(tx, msg.threadId, viewer(t), { limit: 50 }, at(1)),
    );
    expect(detail.notes.map((n) => n.body)).toEqual(["VIP, call back"]);
    expect(detail.messages.some((m) => m.body === "VIP, call back")).toBe(false);
  });

  test("someone else's thread is refused to claim, and a manager can take it over", async () => {
    const t = await tenant();
    const msg = await inbound(t, "hi", "m1");
    await db.withWorkspace(t.ws, (tx) => claimThread(tx, { threadId: msg.threadId, membershipId: t.agent }));
    await expect(
      db.withWorkspace(t.ws, (tx) => claimThread(tx, { threadId: msg.threadId, membershipId: t.owner })),
    ).rejects.toMatchObject({
      code: "thread_already_owned",
    });
    const state = await db.withWorkspace(t.ws, (tx) =>
      assignThread(tx, { threadId: msg.threadId, toMembershipId: t.owner, actorMembershipId: t.owner }),
    );
    expect(state).toMatchObject({ handler: "member", ownerId: t.owner });
    const reasons = (await bare.query("select reason from ownership_changes order by created_at, id")).rows.map(
      (r) => r.reason,
    );
    expect(reasons).toEqual(expect.arrayContaining(["claim", "takeover"]));
  });

  test("snooze hides it from Mine, the timer wakes it, and a resolved thread reopens on the next message with its owner", async () => {
    const t = await tenant();
    const msg = await inbound(t, "hi", "m1");
    await db.withWorkspace(t.ws, (tx) => claimThread(tx, { threadId: msg.threadId, membershipId: t.agent }));
    await db.withWorkspace(t.ws, (tx) =>
      snoozeThread(tx, {
        threadId: msg.threadId,
        actor: t.agent,
        request: { until: at(60).toISOString(), untilReply: false },
        now: at(1),
      }),
    );
    const mine = (view: "mine" | "snoozed") =>
      db.withWorkspace(t.ws, (tx) => listThreads(tx, { view, sort: "newest", limit: 30 }, viewer(t, "agent"), at(2)));
    expect((await mine("mine")).data).toHaveLength(0);
    expect((await mine("snoozed")).data).toHaveLength(1);
    expect(await db.withWorkspace(t.ws, (tx) => wakeThread(tx, msg.cycleId))).toBe(true);
    expect(await db.withWorkspace(t.ws, (tx) => wakeThread(tx, msg.cycleId))).toBe(false);
    expect((await mine("mine")).data).toHaveLength(1);

    await db.withWorkspace(t.ws, (tx) =>
      resolveThread(tx, {
        threadId: msg.threadId,
        actor: t.agent,
        category: "won",
        summary: "Booked",
        summaryRequired: true,
        now: at(3),
      }),
    );
    expect(
      (
        await db.withWorkspace(t.ws, (tx) =>
          listThreads(tx, { view: "resolved", sort: "newest", limit: 30 }, viewer(t), at(4)),
        )
      ).data,
    ).toHaveLength(1);
    await expect(
      db.withWorkspace(t.ws, (tx) =>
        resolveThread(tx, {
          threadId: msg.threadId,
          actor: t.agent,
          category: "won",
          summaryRequired: false,
          now: at(3),
        }),
      ),
    ).rejects.toMatchObject({ code: "cycle_resolved" });

    const back = await inbound(t, "عندي سؤال تاني", "m2", 10);
    expect(back).toMatchObject({ openedCycle: true });
    expect(back.cycle).toMatchObject({ handler: "member", ownerId: t.agent });
  });
});

describe("lists and counts", () => {
  test("views, unread, search in Arabic spellings, and keyset paging", async () => {
    const t = await tenant();
    for (let i = 1; i <= 5; i++) {
      await inbound(t, `رسالة ${i}`, `m${i}`, i, {
        externalId: `v${i}`,
        name: i === 3 ? "أحمد عبد الرحمن" : `Visitor ${i}`,
      });
    }
    const page1 = await db.withWorkspace(t.ws, (tx) =>
      listThreads(tx, { view: "unassigned", sort: "newest", limit: 2 }, viewer(t), at(10)),
    );
    expect(page1.data).toHaveLength(2);
    expect(page1.nextCursor).not.toBeNull();
    const page2 = await db.withWorkspace(t.ws, (tx) =>
      listThreads(tx, { view: "unassigned", sort: "newest", limit: 2, cursor: page1.nextCursor! }, viewer(t), at(10)),
    );
    expect(page2.data).toHaveLength(2);
    expect(new Set([...page1.data, ...page2.data].map((r) => r.id)).size).toBe(4);

    // Search finds the Arabic name through its normalised spellings (CLAUDE.md §11).
    for (const q of ["احمد", "أحمد", "عبد الرحمن"]) {
      const hit = await db.withWorkspace(t.ws, (tx) =>
        listThreads(tx, { view: "unassigned", sort: "newest", limit: 30, search: q }, viewer(t), at(10)),
      );
      expect(
        hit.data.map((r) => r.displayName),
        q,
      ).toContain("أحمد عبد الرحمن");
    }
    expect(page1.data[0]?.unread).toBe(1);
    const counts = await db.withWorkspace(t.ws, (tx) => inboxCounts(tx, viewer(t)));
    expect(counts).toMatchObject({ unassigned: 5, mine: 0, all: 5 });
  });

  test("an agent without see-all gets their own and unassigned threads, not a teammate's", async () => {
    const t = await tenant();
    const a = await inbound(t, "a", "m1", 0, { externalId: "va" });
    await inbound(t, "b", "m2", 0, { externalId: "vb" });
    await db.withWorkspace(t.ws, (tx) => claimThread(tx, { threadId: a.threadId, membershipId: t.owner }));
    const seen = await db.withWorkspace(t.ws, (tx) =>
      listThreads(tx, { view: "all", sort: "newest", limit: 30 }, viewer(t, "agent"), at(1)),
    );
    expect(seen.data).toHaveLength(1);
    const all = await db.withWorkspace(t.ws, (tx) =>
      listThreads(tx, { view: "all", sort: "newest", limit: 30 }, viewer(t), at(1)),
    );
    expect(all.data).toHaveLength(2);
  });

  test("a teammate's thread is not found for an agent, open or resolved, in every view and count", async () => {
    const t = await tenant();
    const mine = await inbound(t, "mine", "m1", 0, { externalId: "va" });
    const theirs = await inbound(t, "theirs", "m2", 0, { externalId: "vb" });
    await inbound(t, "waiting", "m3", 0, { externalId: "vc" });
    await db.withWorkspace(t.ws, async (tx) => {
      await claimThread(tx, { threadId: mine.threadId, membershipId: t.agent });
      await claimThread(tx, { threadId: theirs.threadId, membershipId: t.owner });
    });
    const open = (id: string, who: "owner" | "agent") =>
      db.withWorkspace(t.ws, (tx) => getThreadDetail(tx, id, viewer(t, who), { limit: 10 }, at(1)));
    const act = (id: string, who: "owner" | "agent") =>
      db.withWorkspace(t.ws, (tx) => assertThreadVisible(tx, id, viewer(t, who)));
    await expect(open(theirs.threadId, "agent")).rejects.toMatchObject({ code: "not_found" });
    await expect(act(theirs.threadId, "agent")).rejects.toMatchObject({ code: "not_found" });
    expect((await open(theirs.threadId, "owner")).messages.length).toBeGreaterThan(0);
    expect((await open(mine.threadId, "agent")).messages.length).toBeGreaterThan(0);
    await act(mine.threadId, "agent");

    // Resolved: whoever held the last cycle still decides who sees it.
    for (const [id, actor] of [
      [mine.threadId, t.agent],
      [theirs.threadId, t.owner],
    ] as const)
      await db.withWorkspace(t.ws, (tx) =>
        resolveThread(tx, { threadId: id, actor, category: "resolved", summaryRequired: false, now: at(2) }),
      );
    await expect(open(theirs.threadId, "agent")).rejects.toMatchObject({ code: "not_found" });
    const resolved = (who: "owner" | "agent") =>
      db.withWorkspace(t.ws, (tx) =>
        listThreads(tx, { view: "resolved", sort: "newest", limit: 30 }, viewer(t, who), at(3)),
      );
    expect((await resolved("agent")).data.map((r) => r.id)).toEqual([mine.threadId]);
    expect((await resolved("owner")).data).toHaveLength(2);
  });

  test("a failed send of a teammate's is neither listed nor counted for an agent", async () => {
    const t = await tenant();
    const msg = await inbound(t, "hi", "m1");
    await db.withWorkspace(t.ws, (tx) =>
      sendReply(tx, {
        threadId: msg.threadId,
        membershipId: t.owner,
        request: { clientKey: "client-key-1", body: "yes", attachmentIds: [], confirmedNewActivity: true },
        now: at(1),
      }),
    );
    await bare.query("update outbound_messages set state = 'failed' where thread_id = $1", [msg.threadId]);
    const failed = async (who: "owner" | "agent") => ({
      rows: (
        await db.withWorkspace(t.ws, (tx) =>
          listThreads(tx, { view: "failed_sends", sort: "newest", limit: 30 }, viewer(t, who), at(2)),
        )
      ).data.length,
      count: (await db.withWorkspace(t.ws, (tx) => inboxCounts(tx, viewer(t, who)))).failedSends,
    });
    expect(await failed("owner")).toEqual({ rows: 1, count: 1 });
    expect(await failed("agent")).toEqual({ rows: 0, count: 0 });
  });

  test("search reads every message, whatever Arabic spelling was typed, and treats % and _ as text", async () => {
    const t = await tenant();
    const first = await inbound(t, "عايز أعرف سعر الدورة رقم ٤٥ خصم 50%", "m1", 0, { externalId: "va" });
    await inbound(t, "شكرًا", "m2", 1, { externalId: "va" });
    await inbound(t, "Do you ship to Riyadh?", "m3", 1, { externalId: "vb" });
    const find = async (search: string) =>
      (
        await db.withWorkspace(t.ws, (tx) =>
          listThreads(tx, { view: "all", sort: "newest", limit: 30, search }, viewer(t), at(2)),
        )
      ).data.map((r) => r.id);
    for (const q of ["أعرف", "اعرف", "الدورة", "الدوره", "رقم 45", "50%", "شكرا"])
      expect(await find(q), q).toEqual([first.threadId]);
    expect(await find("RIYADH")).toHaveLength(1);
    expect(await find("%%%")).toHaveLength(0);
    expect(await find("غير موجود")).toHaveLength(0);
  });

  test("the database's search text agrees with the normaliser the contacts use", async () => {
    const samples = [
      "أحمد إبراهيم آدم ٱلله مُحَمَّد مكتبة ى ی ک",
      "ـــمرحباـــ ١٢٣٤٥ ۱۲۳ ٫٬",
      "Order ORD-2026-45123 جاهز للاستلام ＦＵＬＬ ﻻ",
      "a\u200fb\u00adc \u2066x\u2069",
      "Émile STRAßE",
    ];
    for (const s of samples) {
      const row = (await bare.query("select app_internal.search_text($1) as v", [s])).rows[0];
      expect(row.v, s).toBe(normalizeArabic(s));
    }
  });

  test("contacts list searches through the same normaliser as the write", async () => {
    const t = await tenant();
    await db.withWorkspace(t.ws, (tx) =>
      createContact(
        tx,
        { displayName: "إبراهيم", phone: "٠١٠١٢٣٤٥٦٧٨", language: "ar", customFields: {} },
        { defaultCountryCode: "20" },
      ),
    );
    for (const q of ["ابراهيم", "إبراهيم", "+201012345678", "٢٠١٠١٢٣٤٥٦٧٨"]) {
      const rows = await db.withWorkspace(t.ws, (tx) => listContacts(tx, { search: q, limit: 10 }));
      expect(rows, q).toHaveLength(1);
    }
    await expect(
      db.withWorkspace(t.ws, (tx) =>
        createContact(tx, { displayName: "تاني", phone: "+201012345678", language: "ar", customFields: {} }),
      ),
    ).rejects.toMatchObject({ code: "contact_phone_taken" });
  });
});

describe("the agent seam", () => {
  test("an unpublished agent is not called; what it said earlier becomes messages once", async () => {
    const t = await tenant(true);
    const msg = await inbound(t, "hello", "m1");
    expect(msg.forwardToAgent).toBe(true);
    const skipped = await db.withWorkspace(t.ws, (tx) =>
      store.forwardToAgent(tx, { threadId: msg.threadId, messageId: msg.messageId, now: at(0) }),
    );
    expect(skipped).toEqual({ forwarded: false, skipped: "bot_not_published" });
    const before = await db.withWorkspace(t.ws, (tx) =>
      getThreadDetail(tx, msg.threadId, viewer(t), { limit: 50 }, at(0)),
    );
    expect(before.agent).toBeNull();

    // Stand in for a turn: a runtime conversation with a reply and a handoff in its outbox.
    const conv = newId("conv");
    const eu = newId("eu");
    await bare.query(
      "insert into end_users (id, workspace_id, bot_id, connection_id, external_id) values ($1,$2,$3,$4,'x')",
      [eu, t.ws, t.botId, t.channel.bridgeConnectionId],
    );
    await bare.query(
      "insert into conversations (id, workspace_id, bot_id, connection_id, end_user_id, external_id, mode, state, state_bytes) values ($1,$2,$3,$4,$5,$6,'live','{}',2)",
      [conv, t.ws, t.botId, t.channel.bridgeConnectionId, eu, msg.threadId],
    );
    await bare.query("update inbox_threads set agent_conversation_id = $1 where id = $2", [conv, msg.threadId]);
    const outbox = (seq: number, type: string, data: object) =>
      bare.query(
        "insert into outbox_events (id, workspace_id, connection_id, conversation_id, seq, type, payload) values ($1,$2,$3,$4,$5,$6,$7)",
        [
          newId("out"),
          t.ws,
          t.channel.bridgeConnectionId,
          conv,
          seq,
          type,
          JSON.stringify({ turnId: newId("turn"), data }),
        ],
      );
    await outbox(1, "message.created", {
      message: {
        payload: {
          type: "choice",
          text: "تحب نكمل؟",
          options: [
            { label: "أيوه", value: "yes" },
            { label: "لا", value: "no" },
          ],
        },
      },
    });
    await outbox(2, "handoff.requested", { reason: "wants a person", summary: "Asked for a price." });

    const out = await db.withWorkspace(t.ws, (tx) => consumeAgentOutput(tx, msg.threadId, at(1)));
    expect(out.outbound).toHaveLength(1);
    expect(out.handedOff).toEqual({ reason: "wants a person", summary: "Asked for a price." });
    // Reading again writes nothing new.
    expect(await db.withWorkspace(t.ws, (tx) => consumeAgentOutput(tx, msg.threadId, at(2)))).toMatchObject({
      outbound: [],
      handedOff: null,
    });

    const detail = await db.withWorkspace(t.ws, (tx) =>
      getThreadDetail(tx, msg.threadId, viewer(t), { limit: 50 }, at(3)),
    );
    const agentMsg = detail.messages.find((m) => m.authorType === "agent");
    expect(agentMsg?.body).toBe("تحب نكمل؟\n\n1. أيوه\n2. لا");
    // ADR-135 §5: each side links to the other's copy of the same conversation.
    expect(detail.agent).toEqual({ botId: t.botId, conversationId: conv });
    const history = await db.withWorkspace(t.ws, (tx) => conversationTranscript(tx, t.botId!, conv, 10));
    expect(history.conversation.inboxThreadId).toBe(msg.threadId);
    expect(detail.summary).toMatchObject({ handler: "unassigned", aiPaused: true, status: "open" });

    // The dispatcher refuses an agent reply once a person has the thread.
    await db.withWorkspace(t.ws, (tx) => claimThread(tx, { threadId: msg.threadId, membershipId: t.agent }));
    const due = await db.withWorkspace(t.ws, (tx) => leaseOutbound(tx, out.outbound[0]!, "w", at(3)));
    const ctx = await db.withWorkspace(t.ws, (tx) => sendContextOf(tx, due!, at(3)));
    expect(revalidateSend(ctx)).toBe("taken_over");
  });
});

describe("receipts", () => {
  test("a replayed body is stored once", async () => {
    const t = await tenant();
    const body = JSON.stringify({ text: "مرحبا" });
    expect(await db.withWorkspace(t.ws, (tx) => storeReceipt(tx, t.channel.id, body))).toMatch(/^rcp_/);
    expect(await db.withWorkspace(t.ws, (tx) => storeReceipt(tx, t.channel.id, body))).toBeNull();
  });

  test("the pre-tenant lookups see ids only, across workspaces", async () => {
    const a = await tenant();
    await db.withWorkspace(a.ws, (tx) => storeReceipt(tx, a.channel.id, '{"x":1}'));
    const channel = await db.withWorkspace(
      a.ws,
      async () => (await bare.query("select * from lookup.channel_by_id($1)", [a.channel.id])).rows,
    );
    expect(channel).toEqual([{ channel_id: a.channel.id, workspace_id: a.ws }]);
    const due = (await bare.query("select receipt_id, workspace_id from lookup.receipts_due(10)")).rows;
    expect(due.some((r) => r.workspace_id === a.ws)).toBe(true);
  });
});

const template = (name: string, over: Partial<TemplateFields> = {}): TemplateFields => ({
  ...readTemplate({
    id: `prov-${name}`,
    name,
    language: "ar",
    category: "utility",
    status: "approved",
    named: false,
    components: [{ type: "BODY", text: "أهلا {{1}}", example: { body_text: [["منى"]] } }],
  }),
  ...over,
});

/** A finished upload in this thread, as the composer leaves it. */
async function upload(t: Tenant, threadId: string, fileName: string, mimeType: string, membershipId = t.owner) {
  return db.withWorkspace(t.ws, async (tx) => {
    const made = await createUpload(tx, {
      workspaceId: t.ws,
      threadId,
      membershipId,
      userId: t.userId,
      request: { fileName, mimeType, sizeBytes: 1000 },
      now: at(0),
    });
    const { row } = await getUpload(tx, made.attachment.id, membershipId);
    return (await completeUpload(tx, row)).id;
  });
}
const replyWith = (t: Tenant, threadId: string, body: string, attachmentIds: string[], clientKey = "key-files-0001") =>
  db.withWorkspace(t.ws, (tx) =>
    sendReply(tx, {
      threadId,
      membershipId: t.owner,
      request: { clientKey, body, attachmentIds: attachmentIds as never, confirmedNewActivity: false },
      now: at(1),
    }),
  );

describe("sending files (ADR-133 §2)", () => {
  test("two files become two messages that leave in order, and a repeat sends nothing new", async () => {
    const t = await tenant();
    const { threadId } = await inbound(t, "hi", "m1");
    const ids = [
      await upload(t, threadId, "photo.jpg", "image/jpeg"),
      await upload(t, threadId, "الجدول.pdf", "application/pdf"),
    ];
    const sent = await replyWith(t, threadId, "اتفضل", ids);
    expect(sent.outboundIds).toHaveLength(2);
    const detail = await db.withWorkspace(t.ws, (tx) => getThreadDetail(tx, threadId, viewer(t), { limit: 50 }, at(1)));
    const mine = detail.messages.filter((m) => m.authorType === "member");
    expect(mine.map((m) => [m.kind, m.body, m.attachments.map((a) => a.fileName)])).toEqual([
      ["image", "اتفضل", ["photo.jpg"]],
      ["file", null, ["الجدول.pdf"]],
    ]);
    const again = await replyWith(t, threadId, "اتفضل", ids);
    expect(again).toMatchObject({ replayed: true, outboundIds: sent.outboundIds });

    const lease = (id: string | undefined) =>
      db.withWorkspace(t.ws, (tx) => leaseOutbound(tx, id as string, "w1", at(1)));
    expect(await lease(sent.outboundIds[1])).toBeNull();
    const first = await lease(sent.outboundIds[0]);
    expect(first?.file).toMatchObject({ name: "photo.jpg", mime: "image/jpeg" });
    await db.withWorkspace(t.ws, (tx) =>
      finishOutbound(
        tx,
        sent.outboundIds[0] as string,
        first?.epoch as number,
        { kind: "sent", providerMessageId: "p1" },
        at(1),
      ),
    );
    expect(await lease(sent.outboundIds[1])).not.toBeNull();
  });

  test("another member's upload, another thread's and one already sent cannot be attached", async () => {
    const t = await tenant();
    const { threadId } = await inbound(t, "hi", "m1");
    const other = await inbound(t, "hi", "m2", 0, { externalId: "visitor-2" });
    const theirs = await upload(t, threadId, "a.jpg", "image/jpeg", t.agent);
    const elsewhere = await upload(t, other.threadId, "a.jpg", "image/jpeg");
    const mine = await upload(t, threadId, "a.jpg", "image/jpeg");
    await replyWith(t, threadId, "", [mine], "key-files-used");
    for (const id of [theirs, elsewhere, mine])
      await expect(replyWith(t, threadId, "x", [id], `key-${id}`)).rejects.toMatchObject({
        code: "validation_failed",
      });
  });

  test("a type the channel cannot send is refused before upload", async () => {
    const t = await tenant();
    const { threadId } = await inbound(t, "hi", "m1");
    await expect(upload(t, threadId, "x.exe", "application/x-msdownload")).rejects.toMatchObject({
      code: "validation_failed",
    });
  });
});

describe("templates (ADR-133 §4)", () => {
  async function whatsapp() {
    const t = await tenant();
    const { threadId } = await inbound(t, "hi", "m1");
    await bare.query("update inbox_channels set kind = 'whatsapp' where id = $1", [t.channel.id]);
    return { ...t, threadId };
  }
  const save = (t: Tenant, list: TemplateFields[], minute = 0) =>
    db.withWorkspace(t.ws, async (tx) => {
      await saveTemplates(tx, t.channel.id, list, at(minute));
      return listChannelTemplates(tx, t.channel.id);
    });
  const send = (t: Tenant & { threadId: string }, templateId: string, values: Record<string, string>, key: string) =>
    db.withWorkspace(t.ws, (tx) =>
      sendTemplate(tx, {
        threadId: t.threadId,
        membershipId: t.owner,
        request: { clientKey: key, templateId: templateId as never, values },
        // Two days later the window is closed: only a template may be sent.
        now: at(2 * 24 * 60),
      }),
    );

  test("a sync updates in place and drops what the provider no longer lists", async () => {
    const t = await whatsapp();
    const [first] = await save(t, [template("welcome"), template("old")]).then((l) =>
      l.filter((x) => x.name === "welcome"),
    );
    const after = await save(t, [template("welcome", { status: "paused" })], 1);
    expect(after.map((x) => [x.id, x.name, x.status])).toEqual([[first?.id, "welcome", "paused"]]);
  });

  test("an approved template goes through a closed window with the text staff saw", async () => {
    const t = await whatsapp();
    const [made] = await save(t, [template("welcome")]);
    const sent = await send(t, made?.id as string, { "1": "منى" }, "key-template-1");
    const due = await db.withWorkspace(t.ws, (tx) => leaseOutbound(tx, sent.outboundId, "w1", at(2 * 24 * 60)));
    expect(due?.message).toMatchObject({
      kind: "template",
      body: "أهلا منى",
      payload: { template: { name: "welcome", language: "ar", params: ["منى"] } },
    });
    const ctx = await db.withWorkspace(t.ws, (tx) =>
      sendContextOf(tx, due as NonNullable<typeof due>, at(2 * 24 * 60)),
    );
    expect(revalidateSend(ctx)).toBeNull();
  });

  test("a template that writes to a customer again takes the reopened ticket with it (ADR-139)", async () => {
    const t = await whatsapp();
    const [made] = await save(t, [template("welcome")]);
    const boss = { membershipId: t.owner, seeAll: true };
    const ticket = await db.withWorkspace(t.ws, async (tx) => {
      const { id } = await store.createTicket(tx, { subject: "s", threadId: t.threadId as never }, boss);
      await store.solveTicket(tx, id, undefined, boss, at(1));
      await store.reopenTicket(tx, id, boss);
      await store.assignTicket(tx, id, null, boss);
      return store.getTicket(tx, id, boss);
    });
    expect(ticket).toMatchObject({ status: "open", assigneeMembershipId: null });
    await send(t, made?.id as string, { "1": "منى" }, "key-template-9");
    const after = await db.withWorkspace(t.ws, (tx) => store.getTicket(tx, ticket.id, boss));
    expect(after.assigneeMembershipId).toBe(t.owner);
  });

  test("a missing value, an unapproved template and an opted-out customer are refused", async () => {
    const t = await whatsapp();
    const list = await save(t, [
      template("ok"),
      template("waiting", { status: "pending" }),
      template("media", { unsupported: "header_media" }),
      template("offer", { category: "marketing" }),
    ]);
    const id = (name: string) => list.find((x) => x.name === name)?.id as string;
    await expect(send(t, id("ok"), {}, "key-t-00001")).rejects.toMatchObject({ code: "validation_failed" });
    for (const name of ["waiting", "media"])
      await expect(send(t, id(name), { "1": "x" }, "key-t-00002")).rejects.toMatchObject({
        code: "template_not_sendable",
      });
    await bare.query(`update contacts set consent = '{"whatsapp":"opted_out"}' where workspace_id = $1`, [t.ws]);
    await expect(send(t, id("offer"), { "1": "x" }, "key-t-00003")).rejects.toMatchObject({
      code: "contact_opted_out",
    });
    await expect(send(t, id("ok"), { "1": "x" }, "key-t-00004")).resolves.toMatchObject({ replayed: false });
  });
});

describe("automatic contacts (ADR-134)", () => {
  const people = async (t: Tenant) =>
    (await bare.query("select id, display_name, phone_e164, email from contacts where workspace_id = $1", [t.ws])).rows;

  test("a customer with a number becomes one contact, whatever channel identity they write from", async () => {
    const t = await tenant();
    await inbound(t, "hi", "m1");
    await inbound(t, "hi again", "m2");
    await inbound(t, "hi", "m3", 1, { ...customer(2) });
    const rows = await people(t);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ display_name: "مي أحمد", phone_e164: "+201012345678" });
  });

  test("two first messages at once make one contact", async () => {
    const t = await tenant();
    await Promise.all([1, 2, 3].map((n) => inbound(t, "hi", `m${n}`, 0, customer(n))));
    expect(await people(t)).toHaveLength(1);
    const { rows } = await bare.query("select distinct contact_id from channel_identities where workspace_id = $1", [
      t.ws,
    ]);
    expect(rows).toHaveLength(1);
  });

  test("an anonymous visitor gets none, and an archived contact is linked, not copied", async () => {
    const t = await tenant();
    await inbound(t, "hi", "m1", 0, { externalId: "anon", name: "زائر" });
    expect(await people(t)).toEqual([]);
    await inbound(t, "hi", "m2");
    await bare.query("update contacts set status = 'archived' where workspace_id = $1", [t.ws]);
    await inbound(t, "hi", "m3", 1, customer(3));
    expect(await people(t)).toHaveLength(1);
  });
});

describe("two tenants", () => {
  const TABLES = [
    "contacts",
    "inbox_channels",
    "channel_identities",
    "inbox_threads",
    "thread_cycles",
    "inbox_messages",
    "outbound_messages",
    "internal_notes",
    "ownership_changes",
    "thread_read_states",
    "channel_receipts",
    "inbox_attachments",
    "message_templates",
    "tickets",
    "ticket_events",
  ];

  test("every inbox table is invisible to the other workspace, both ways", async () => {
    const a = await tenant();
    const b = await tenant();
    for (const t of [a, b]) {
      await db.withWorkspace(t.ws, (tx) =>
        createContact(tx, {
          displayName: "C",
          phone: `+2010${Math.floor(1e7 + Math.random() * 9e7)}`,
          language: "ar",
          customFields: {},
        }),
      );
      const msg = await inbound(t, "hi", "m1");
      await db.withWorkspace(t.ws, (tx) =>
        addNote(tx, { threadId: msg.threadId, membershipId: t.owner, body: "n", mentions: [] }),
      );
      await db.withWorkspace(t.ws, (tx) =>
        sendReply(tx, {
          threadId: msg.threadId,
          membershipId: t.owner,
          now: at(1),
          request: { clientKey: "key-iso-0001", body: "r", attachmentIds: [], confirmedNewActivity: false },
        }),
      );
      await db.withWorkspace(t.ws, (tx) => storeReceipt(tx, t.channel.id, `{"ws":"${t.ws}"}`));
      await db.withWorkspace(t.ws, (tx) => insertAttachments(tx, msg.messageId, [{ mimeType: "image/jpeg" }]));
      await db.withWorkspace(t.ws, (tx) => saveTemplates(tx, t.channel.id, [template("welcome")], at(0)));
      await db.withWorkspace(t.ws, (tx) => store.createTicket(tx, { subject: "s" }, viewer(t)));
    }
    for (const [mine, theirs] of [
      [a, b],
      [b, a],
    ] as const) {
      for (const table of TABLES) {
        const seen = await db.withWorkspace(
          mine.ws,
          async (tx) =>
            (await tx.execute(sql.raw(`select workspace_id from ${table}`))).rows as { workspace_id: string }[],
        );
        expect(seen.length, table).toBeGreaterThan(0);
        expect(new Set(seen.map((r) => r.workspace_id)), table).toEqual(new Set([mine.ws]));
        expect(
          seen.some((r) => r.workspace_id === theirs.ws),
          table,
        ).toBe(false);
      }
    }
  });

  test("another workspace's thread cannot be read, replied to or claimed", async () => {
    const a = await tenant();
    const b = await tenant();
    const msg = await inbound(a, "hi", "m1");
    await expect(
      db.withWorkspace(b.ws, (tx) => claimThread(tx, { threadId: msg.threadId, membershipId: b.owner })),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      db.withWorkspace(b.ws, (tx) => getThreadDetail(tx, msg.threadId, viewer(b), { limit: 10 }, at(1))),
    ).rejects.toMatchObject({ code: "not_found" });
  });
});

describe("tickets (ADR-139)", () => {
  /** The agent hands the conversation over, as its outbox says it. */
  async function handOver(t: Tenant, threadId: string, seq: number, data: { reason: string; summary: string }) {
    const [known] = (
      await bare.query("select agent_conversation_id as id from inbox_threads where id = $1", [threadId])
    ).rows;
    let conv = known?.id as string | null;
    if (!conv) {
      conv = newId("conv");
      const eu = newId("eu");
      await bare.query(
        "insert into end_users (id, workspace_id, bot_id, connection_id, external_id) values ($1,$2,$3,$4,$5)",
        [eu, t.ws, t.botId, t.channel.bridgeConnectionId, `u-${threadId}`],
      );
      await bare.query(
        "insert into conversations (id, workspace_id, bot_id, connection_id, end_user_id, external_id, mode, status, state, state_bytes) values ($1,$2,$3,$4,$5,$6,'live','handed_off','{}',2)",
        [conv, t.ws, t.botId, t.channel.bridgeConnectionId, eu, threadId],
      );
      await bare.query("update inbox_threads set agent_conversation_id = $1 where id = $2", [conv, threadId]);
    }
    await bare.query(
      "insert into outbox_events (id, workspace_id, connection_id, conversation_id, seq, type, payload) values ($1,$2,$3,$4,$5,'handoff.requested',$6)",
      [
        newId("out"),
        t.ws,
        t.channel.bridgeConnectionId,
        conv,
        seq,
        JSON.stringify({ turnId: newId("turn"), data: { ...data, variables: {} } }),
      ],
    );
    await db.withWorkspace(t.ws, (tx) => consumeAgentOutput(tx, threadId, at(seq)));
    return conv;
  }
  const list = (t: Tenant, view: "unsolved" | "mine" | "unassigned" | "solved" = "unsolved", who?: "owner" | "agent") =>
    db.withWorkspace(t.ws, (tx) => store.listTickets(tx, { view, limit: 50 }, viewer(t, who)));
  const read = (t: Tenant, id: string) => db.withWorkspace(t.ws, (tx) => store.getTicket(tx, id, viewer(t)));
  const thread = (t: Tenant, id: string) =>
    db.withWorkspace(t.ws, (tx) => getThreadDetail(tx, id, viewer(t), { limit: 50 }, at(60)));
  /** Points the bot at a published version; what is in it does not matter here. */
  async function publish(t: Tenant) {
    const version = newId("ver");
    await bare.query(
      "insert into bot_versions (id, workspace_id, bot_id, number, label, definition, definition_hash) values ($1,$2,$3,1,'v1','{}',$4)",
      [version, t.ws, t.botId, "0".repeat(64)],
    );
    await bare.query("update bots set published_version_id = $1 where id = $2", [version, t.botId]);
  }
  const complaint = { reason: "العميل يشتكي من تأخر الطلب", summary: "الطلب متأخر أسبوعًا." };

  test("the whole cycle: complaint, handoff, taken, waiting, answered, solved, and the agent answers again", async () => {
    const t = await tenant(true);
    const msg = await inbound(t, "طلبي متأخر", "m1");
    const conv = await handOver(t, msg.threadId, 1, complaint);

    const [ticket] = await list(t, "unassigned", "agent");
    expect(ticket).toMatchObject({
      number: 1,
      subject: complaint.reason,
      summary: complaint.summary,
      status: "open",
      origin: "agent",
      botId: t.botId,
      threadId: msg.threadId,
      customerName: "مي أحمد",
      channelKind: "web_chat",
      assigneeMembershipId: null,
    });
    const id = ticket!.id;
    expect((await thread(t, msg.threadId)).ticket).toEqual({ id, number: 1, status: "open" });
    const line = (
      await bare.query("select payload from inbox_messages where thread_id = $1 and kind = 'system'", [msg.threadId])
    ).rows[0];
    expect(line.payload).toMatchObject({ event: "handoff", ticketId: id, ticketNumber: 1 });

    // Taking the ticket takes the conversation.
    await db.withWorkspace(t.ws, (tx) => store.assignTicket(tx, id, t.agent, viewer(t, "agent")));
    expect((await thread(t, msg.threadId)).summary).toMatchObject({ handler: "member", ownerMembershipId: t.agent });
    expect(await list(t, "mine", "agent")).toHaveLength(1);

    // Waiting for the customer, whose next message opens both again.
    const taken = await read(t, id);
    const waiting = await db.withWorkspace(t.ws, (tx) =>
      store.updateTicket(tx, id, { status: "waiting" }, taken.revision, viewer(t, "agent")),
    );
    expect(waiting.status).toBe("waiting");
    expect((await thread(t, msg.threadId)).summary.status).toBe("pending");
    await inbound(t, "رقم الطلب 55", "m2", 5);
    expect((await read(t, id)).status).toBe("open");

    // Solving it ends the conversation's cycle.
    const solved = await db.withWorkspace(t.ws, (tx) =>
      store.solveTicket(tx, id, "أُعيد إرسال الطلب", viewer(t, "agent"), at(6)),
    );
    expect(solved).toMatchObject({ status: "solved", solution: "أُعيد إرسال الطلب", assigneeMembershipId: t.agent });
    expect(solved.events.map((e) => e.kind)).toEqual(["opened", "assigned", "waiting", "open", "solved"]);
    const after = await thread(t, msg.threadId);
    expect(after.cycles[0]).toMatchObject({ status: "resolved", closingSummary: "أُعيد إرسال الطلب" });
    expect(after.ticket).toBeNull();

    // The customer writes again: the agent has it, and a step-built bot is first told the handoff ended.
    const next = await inbound(t, "شكرًا، عندي سؤال", "m3", 10);
    expect(next).toMatchObject({ openedCycle: true, forwardToAgent: true });
    const forward = (m: { threadId: string; messageId: string }) =>
      db.withWorkspace(t.ws, (tx) =>
        store.forwardToAgent(tx, { threadId: m.threadId, messageId: m.messageId, now: at(10) }),
      );
    const kinds = async () =>
      (await bare.query("select kind from inbound_events where conversation_id = $1 order by seq", [conv])).rows.map(
        (r) => r.kind,
      );
    await publish(t);
    expect(await forward(next)).toMatchObject({ forwarded: true });
    expect(await kinds()).toEqual(["handoff_release", "message"]);
    await bare.query("update conversations set status = 'idle' where id = $1", [conv]);
    await forward(await inbound(t, "?", "m4", 11));
    expect(await kinds()).toEqual(["handoff_release", "message", "message"]);
  });

  test("a second handoff adds to the open ticket and frees it for anyone; a solved one is left alone", async () => {
    const t = await tenant(true);
    const msg = await inbound(t, "مشكلة", "m1");
    await handOver(t, msg.threadId, 1, complaint);
    const id = (await list(t))[0]!.id;
    await db.withWorkspace(t.ws, (tx) => store.assignTicket(tx, id, t.agent, viewer(t, "agent")));
    await db.withWorkspace(t.ws, (tx) => store.resumeAi(tx, { threadId: msg.threadId, actor: t.agent }));
    // Giving the chat back to the agent leaves the ticket with its person.
    expect(await read(t, id)).toMatchObject({ status: "open", assigneeMembershipId: t.agent });

    await handOver(t, msg.threadId, 2, { reason: "سأل عن شخص مرة أخرى", summary: "" });
    const again = await read(t, id);
    expect(again).toMatchObject({ assigneeMembershipId: null, subject: complaint.reason, summary: complaint.summary });
    expect(again.events.at(-1)).toMatchObject({ kind: "handed_over", detail: "سأل عن شخص مرة أخرى" });

    await db.withWorkspace(t.ws, (tx) =>
      resolveThread(tx, {
        threadId: msg.threadId,
        actor: t.owner,
        category: "resolved",
        summary: "تم",
        summaryRequired: false,
        now: at(3),
      }),
    );
    expect(await read(t, id)).toMatchObject({ status: "solved", solution: "تم" });
    await inbound(t, "مشكلة ثانية", "m2", 20);
    await handOver(t, msg.threadId, 3, { reason: "", summary: "" });
    const [second] = await list(t);
    // Neither a reason nor a summary: the customer's own words name it.
    expect(second).toMatchObject({ number: 2, subject: "مشكلة ثانية" });
    await expect(db.withWorkspace(t.ws, (tx) => store.reopenTicket(tx, id, viewer(t)))).rejects.toMatchObject({
      code: "ticket_already_open",
    });
  });

  test("the inbox's own claim, assign and release move the ticket", async () => {
    const t = await tenant(true);
    const msg = await inbound(t, "hi", "m1");
    await handOver(t, msg.threadId, 1, complaint);
    const id = (await list(t))[0]!.id;
    await db.withWorkspace(t.ws, (tx) => claimThread(tx, { threadId: msg.threadId, membershipId: t.agent }));
    expect((await read(t, id)).assigneeMembershipId).toBe(t.agent);
    await db.withWorkspace(t.ws, (tx) =>
      assignThread(tx, { threadId: msg.threadId, toMembershipId: null, actorMembershipId: t.owner }),
    );
    expect((await read(t, id)).assigneeMembershipId).toBeNull();
  });

  test("a teammate's ticket is not found for staff, nor may they give one away", async () => {
    const t = await tenant();
    const mine = await db.withWorkspace(t.ws, (tx) => store.createTicket(tx, { subject: "Owner's" }, viewer(t)));
    const staff = viewer(t, "agent");
    expect(await list(t, "unsolved", "agent")).toEqual([]);
    expect(await db.withWorkspace(t.ws, (tx) => store.ticketCounts(tx, staff))).toEqual({
      unsolved: 0,
      mine: 0,
      unassigned: 0,
      waiting: 0,
    });
    for (const act of [
      () => db.withWorkspace(t.ws, (tx) => store.getTicket(tx, mine.id, staff)),
      () => db.withWorkspace(t.ws, (tx) => store.updateTicket(tx, mine.id, { priority: "low" }, 0, staff)),
      () => db.withWorkspace(t.ws, (tx) => store.assignTicket(tx, mine.id, t.agent, staff)),
      () => db.withWorkspace(t.ws, (tx) => store.solveTicket(tx, mine.id, undefined, staff, at(1))),
    ])
      await expect(act()).rejects.toMatchObject({ code: "not_found" });
    const theirs = await db.withWorkspace(t.ws, (tx) => store.createTicket(tx, { subject: "Mine" }, staff));
    await expect(
      db.withWorkspace(t.ws, (tx) => store.assignTicket(tx, theirs.id, t.owner, staff)),
    ).rejects.toMatchObject({ code: "forbidden" });
  });

  test("numbers are counted per workspace and never clash when two open at once", async () => {
    const [a, b] = [await tenant(), await tenant()];
    const made = await Promise.all(
      Array.from({ length: 6 }, (_, i) =>
        db.withWorkspace(a.ws, (tx) => store.createTicket(tx, { subject: `n${i}` }, viewer(a))),
      ),
    );
    expect(made.map((x) => x.number).sort()).toEqual([1, 2, 3, 4, 5, 6]);
    expect((await db.withWorkspace(b.ws, (tx) => store.createTicket(tx, { subject: "b" }, viewer(b)))).number).toBe(1);
    await expect(db.withWorkspace(b.ws, (tx) => store.getTicket(tx, made[0]!.id, viewer(b)))).rejects.toMatchObject({
      code: "not_found",
    });
    const page = await db.withWorkspace(a.ws, (tx) => store.listTickets(tx, { view: "unsolved", limit: 2 }, viewer(a)));
    expect(page).toHaveLength(3);
  });

  test("history is append-only for the application", async () => {
    const t = await tenant();
    await db.withWorkspace(t.ws, (tx) => store.createTicket(tx, { subject: "s" }, viewer(t)));
    await expect(
      db.withWorkspace(t.ws, (tx) => tx.execute(sql`update ticket_events set detail = 'x'`)),
    ).rejects.toThrow();
  });
});
