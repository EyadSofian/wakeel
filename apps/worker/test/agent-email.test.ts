import { randomBytes } from "node:crypto";
import { Writable } from "node:stream";
import { AIMessage } from "@langchain/core/messages";
import { fakeModel } from "@langchain/core/testing";
import type { MailMessage, MailServer } from "@wakeel/connectors";
import { AgentSpec, AppError, ConnectorToolSpec, emptyState, newId } from "@wakeel/contracts";
import {
  appendInboundEvent,
  createAgent,
  createDatabase,
  createIntegration,
  createWorkspace,
  type Database,
  EMAILS_PER_CONVERSATION,
  type Keyring,
  listTurnEvents,
  sql,
} from "@wakeel/db";
import { type StartedTestDatabase, startTestDatabase, superuserQuery } from "@wakeel/db/testing";
import { createLogger } from "@wakeel/telemetry";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { type StaffAlertJob, sendStaffAlert } from "../src/agent/alerts";
import { connectorPort } from "../src/agent/connector-port";
import { turnInput } from "../src/agent/turn";
import { drainConversation, runJanitor, type TurnDeps } from "../src/turn/index";

/**
 * ADR-130 in the worker, against real Postgres and a fake mail port: e-mail cards send once and only
 * to the right person, alerts are sent once and never hold a reply, and a silent customer is handed
 * to a person once.
 */
let database: StartedTestDatabase;
let db: Database;
const keyring: Keyring = { current: { version: 1, key: new Uint8Array(randomBytes(32)) } };
const logger = createLogger({
  service: "worker",
  level: "silent",
  destination: new Writable({ write: (_c, _e, d) => d() }),
});
const PASSWORD = "fixture-mail-password";
const signal = new AbortController().signal;
let sent: { server: MailServer; message?: MailMessage | undefined }[];
let failWith: (() => unknown) | undefined;
const mail = () => async (server: MailServer, message?: MailMessage) => {
  sent.push({ server, message });
  if (failWith) throw failWith();
  return { accepted: message?.to.length ?? 0, rejected: 0 };
};

beforeAll(async () => {
  database = await startTestDatabase();
  db = createDatabase({ url: database.urls.rw, maxConnections: 8 });
}, 60_000);
afterAll(async () => {
  await db?.close();
  await database?.stop();
});
beforeEach(() => {
  sent = [];
  failWith = undefined;
});
const su = <T>(q: string, params: unknown[]) => superuserQuery(database.urls, q, params) as Promise<T[]>;

async function seed(
  patch: (connectionId: string) => Record<string, unknown> = () => ({}),
  options: { mode?: "live" | "emulator"; attributes?: Record<string, unknown> } = {},
) {
  const { mode = "live", attributes = { name: "كريم", email: "karim@example.test" } } = options;
  const userId = newId("usr");
  await su("insert into users (id, email, name) values ($1, $2, 'B')", [userId, `${userId}@example.test`]);
  const { workspace } = await createWorkspace(db, {
    name: "Mail",
    slug: `m-${randomBytes(4).toString("hex")}`,
    ownerUserId: userId,
  });
  const ws = workspace.id;
  return db.withWorkspace(ws, async (tx) => {
    const mailbox = await createIntegration(tx, keyring, {
      provider: "email",
      name: "بريد الدعم",
      settings: { host: "smtp.example.test", port: 465, username: "bot@example.test", fromEmail: "bot@example.test" },
      secrets: { password: PASSWORD },
      userId,
      checkedAt: new Date(),
    });
    const spec = AgentSpec.parse({
      specVersion: 1,
      name: "ماجد",
      instructions: "Help trainees study and choose a course.",
      model: { id: "gpt-6.1-terra" },
      ...patch(mailbox.id),
    });
    const { botId } = await createAgent(tx, { name: "Majed", slug: "majed", spec, createdBy: userId });
    const ids = {
      ws,
      botId,
      mailbox,
      connectionId: newId("conn"),
      endUserId: newId("eu"),
      conversationId: newId("conv"),
    };
    await tx.execute(
      sql`insert into bridge_connections (id, workspace_id, bot_id, name, target) values (${ids.connectionId}, ${ws}, ${botId}, 'Chat', 'draft')`,
    );
    await tx.execute(
      sql`insert into end_users (id, workspace_id, bot_id, connection_id, external_id, attributes) values (${ids.endUserId}, ${ws}, ${botId}, ${ids.connectionId}, 'u1', ${JSON.stringify(attributes)}::jsonb)`,
    );
    await tx.execute(sql`insert into conversations (id, workspace_id, bot_id, connection_id, end_user_id, external_id, mode, status, state, state_bytes)
      values (${ids.conversationId}, ${ws}, ${botId}, ${ids.connectionId}, ${ids.endUserId}, 'c1', ${mode}, 'idle', ${JSON.stringify(emptyState())}::jsonb, 60)`);
    return ids;
  });
}
type Seeded = Awaited<ReturnType<typeof seed>>;

const say = (c: Seeded, text: string, metadata: Record<string, never> | Record<string, unknown> = {}) =>
  db.withWorkspace(c.ws, (tx) =>
    appendInboundEvent(tx, {
      conversationId: c.conversationId,
      kind: "message",
      payload: { message: { type: "text", text, format: "plain" }, metadata: metadata as never },
    }),
  );

function deps(replies: AIMessage[], clock?: TurnDeps["clock"], queue?: (job: StaffAlertJob) => Promise<void>) {
  const model = fakeModel();
  for (const r of replies) model.respond(r);
  const alerts: StaffAlertJob[] = [];
  const d: TurnDeps = {
    db,
    owner: `t-${randomBytes(3).toString("hex")}`,
    logger,
    keyring,
    enginePorts: () => {
      throw new Error("agents do not use the workflow engine");
    },
    publish: async () => {},
    sleep: async () => {},
    heartbeatMs: 0,
    ...(clock ? { clock } : {}),
    agents: {
      llm: { chatModel: async () => model as never },
      knowledge: () => ({ search: async () => ({ passages: [] }) }),
      code: () => ({ run: async () => ({ ok: true, value: null, patches: {}, said: [], logs: [] }) }),
      egress: async () => ({ status: 200, headers: {}, body: new Uint8Array() }),
      mail,
      enqueueAlert:
        queue ??
        (async (job) => {
          alerts.push(job);
        }),
    },
  };
  return { d, alerts, model };
}
const alertDeps = { db: undefined as unknown as Database, keyring, mail, now: () => new Date() };
const deliver = (job: StaffAlertJob, lastAttempt = false) =>
  sendStaffAlert({ ...alertDeps, db }, job, { lastAttempt, log: logger });
const conversation = async (c: Seeded) =>
  (
    await su<{ status: string; expires_at: Date | null; handoff: { reason: string } | null }>(
      "select status, expires_at, handoff from conversations where id = $1",
      [c.conversationId],
    )
  )[0];

describe("e-mail cards", () => {
  const card = (c: Seeded, recipient: "user" | "given" = "user") =>
    ConnectorToolSpec.parse({
      kind: "connector",
      name: "email_document",
      description: "E-mails a file.",
      connector: "email",
      action: "send_document",
      connectionId: c.mailbox.id,
      fixed: { recipient },
      input: { type: "object" },
    });
  const input = { title: "نتيجة الاختبار", sections: [{ heading: "س1", text: "ج: ب", mark: "correct" }] };
  const port = (c: Seeded, attributes: Record<string, unknown> = { email: "karim@example.test" }, mode = "live") =>
    connectorPort(
      {
        db,
        keyring,
        mail,
        now: () => new Date(),
        egress: async () => {
          throw new Error("mail never uses HTTP");
        },
        endUser: { attributes: attributes as never },
      },
      {
        workspaceId: c.ws,
        botId: c.botId,
        conversationId: c.conversationId,
        turnId: newId("turn"),
        epoch: 1,
        mode: mode as "live",
      },
    );

  test("sends the file to the account's address once, and replays the same answer", async () => {
    const c = await seed();
    const call = { tool: card(c), input, idempotencyKey: "t:1", signal };
    const first = await port(c).run(call);
    expect(first).toMatchObject({ sent: true, to: "karim@example.test" });
    expect(await port(c).run(call)).toEqual(first);
    expect(sent).toHaveLength(1);
    expect(sent[0]?.message?.to).toEqual(["karim@example.test"]);
    expect(sent[0]?.message?.attachment?.fileName).toBe("نتيجة_الاختبار.doc");
    expect(JSON.stringify(first)).not.toContain(PASSWORD);
  });

  test("a test chat, a missing address and an address from the model all send nothing", async () => {
    const c = await seed();
    const call = { tool: card(c), input, idempotencyKey: "t:1", signal };
    await expect(port(c, undefined, "emulator").run(call)).rejects.toMatchObject({
      code: "connector_test_write_requires_confirmation",
    });
    await expect(port(c, {}).run(call)).rejects.toMatchObject({ code: "email_recipient_missing" });
    await expect(port(c).run({ ...call, input: { ...input, email: "thief@example.test" } })).rejects.toMatchObject({
      code: "validation_failed",
    });
    expect(sent).toHaveLength(0);
  });

  test("a refusal may be tried again; a lost answer may not", async () => {
    const c = await seed();
    const call = { tool: card(c), input, idempotencyKey: "t:1", signal };
    failWith = () => new AppError("mail_rejected");
    await expect(port(c).run(call)).rejects.toMatchObject({ code: "mail_rejected" });
    failWith = () => new AppError("connector_write_uncertain");
    await expect(port(c).run(call)).rejects.toMatchObject({ code: "connector_write_uncertain" });
    failWith = undefined;
    await expect(port(c).run(call)).rejects.toMatchObject({ code: "connector_write_uncertain" });
    expect(sent).toHaveLength(2);
  });

  test("a refused sign-in marks the mailbox, without the password", async () => {
    const c = await seed();
    failWith = () => new AppError("mail_login_rejected");
    await expect(port(c).run({ tool: card(c), input, idempotencyKey: "t:1", signal })).rejects.toMatchObject({
      code: "mail_login_rejected",
    });
    const [row] = await su<{ status: string }>("select * from integration_connections where id = $1", [c.mailbox.id]);
    expect(row?.status).toBe("expired");
    expect(JSON.stringify(row)).not.toContain(PASSWORD);
  });

  test("a conversation has a daily limit", async () => {
    const c = await seed();
    const send = (i: number) =>
      port(c).run({
        tool: card(c),
        input: { ...input, title: `ملف ${i}` },
        idempotencyKey: `t:${i}`,
        signal,
      });
    for (let i = 0; i < EMAILS_PER_CONVERSATION; i++) await send(i);
    await expect(send(99)).rejects.toMatchObject({ code: "email_limit_reached" });
    expect(sent).toHaveLength(EMAILS_PER_CONVERSATION);
  });
});

describe("staff alerts", () => {
  const alerts = (connectionId: string) => ({ alerts: { connectionId, to: ["team@example.test"] } });
  const page = {
    conversationUrl: "https://chat.example.test/app/accounts/2/conversations/9",
    page: { path: "/courses/pmp", title: "PMP" },
  };

  test("one e-mail for a new conversation, with the facts and the link, shown in the trace", async () => {
    const c = await seed(alerts);
    const { d, alerts: queued } = deps([new AIMessage("أهلًا"), new AIMessage("تمام")]);
    await say(c, "عايز كورس PMP", page);
    await drainConversation(d, c.conversationId);
    await say(c, "شكرًا");
    await drainConversation(d, c.conversationId);
    expect(queued.map((q) => q.kind)).toEqual(["new"]);
    const job = queued[0] as StaffAlertJob;
    expect(await deliver(job)).toBe("sent");
    expect(await deliver(job)).toBe("skipped");
    expect(sent).toHaveLength(1);
    const text = sent[0]?.message?.text ?? "";
    for (const part of ["كريم", "karim@example.test", "عايز كورس PMP", "/courses/pmp", page.conversationUrl])
      expect(text).toContain(part);
    const events = await db.withWorkspace(c.ws, (tx) => listTurnEvents(tx, job.turnId));
    expect(events.at(-1)).toMatchObject({ type: "tool_finished", tool: "staff_alert", ok: true });
    expect(JSON.stringify(events)).not.toContain("team@example.test");
  });

  test("a hand-over alert carries the reason and the summary", async () => {
    const c = await seed((id) => ({
      alerts: { connectionId: id, to: ["team@example.test"], newConversation: false },
      tools: [{ kind: "handoff", name: "hand_over", description: "Give the chat to a person." }],
    }));
    const { d, alerts: queued } = deps([
      new AIMessage({
        content: "",
        tool_calls: [
          { id: "h1", name: "hand_over", args: { reason: "عايز خصم", summary: "مهتم بكورس PMP" }, type: "tool_call" },
        ],
      }),
      new AIMessage("هيكلمك زميل."),
    ]);
    await say(c, "عايز أكلم حد");
    await drainConversation(d, c.conversationId);
    expect(queued.map((q) => q.kind)).toEqual(["handoff"]);
    await deliver(queued[0] as StaffAlertJob);
    expect(sent[0]?.message?.text).toContain("عايز خصم");
    expect(sent[0]?.message?.text).toContain("مهتم بكورس PMP");
  });

  test("a queue that is down never costs the reply; a failing mailbox ends in the trace", async () => {
    const c = await seed(alerts);
    const broken = deps([new AIMessage("أهلًا")], undefined, async () => {
      throw new Error("redis is down");
    });
    await say(c, "سلام");
    expect(await drainConversation(broken.d, c.conversationId)).toMatchObject({ turns: 1 });
    const [turn] = await su<{ id: string; status: string }>("select id, status from turns where conversation_id = $1", [
      c.conversationId,
    ]);
    expect(turn?.status).toBe("completed");
    const job: StaffAlertJob = {
      workspaceId: c.ws,
      conversationId: c.conversationId,
      turnId: turn?.id as string,
      kind: "new",
    };
    failWith = () => new AppError("fetch_failed", { host: "smtp.example.test", message: "down" });
    await expect(deliver(job)).rejects.toMatchObject({ code: "fetch_failed" });
    expect(await deliver(job, true)).toBe("skipped");
    const events = await db.withWorkspace(c.ws, (tx) => listTurnEvents(tx, job.turnId));
    expect(events.at(-1)).toMatchObject({ tool: "staff_alert", ok: false, error: { code: "fetch_failed" } });
  });

  test("a test chat alerts nobody, and the model never sees the team's link", async () => {
    const c = await seed(alerts, { mode: "emulator" });
    const { d, alerts: queued } = deps([new AIMessage("أهلًا")]);
    await say(c, "سلام", page);
    await drainConversation(d, c.conversationId);
    expect(queued).toEqual([]);
    const input = turnInput([
      { kind: "message", payload: { message: { type: "text", text: "x", format: "plain" }, metadata: page } } as never,
    ]);
    expect(JSON.stringify(input)).toContain("/courses/pmp");
    expect(JSON.stringify(input)).not.toContain("chat.example.test");
  });

  test("another workspace cannot send with this conversation", async () => {
    const mine = await seed(alerts);
    const other = await seed(alerts);
    await expect(
      deliver({ workspaceId: other.ws, conversationId: mine.conversationId, turnId: newId("turn"), kind: "new" }),
    ).rejects.toMatchObject({ code: "not_found" });
    expect(sent).toHaveLength(0);
  });
});

describe("a customer who goes quiet", () => {
  const followUp = { followUp: { minutes: 15, message: "هحولك لزميل يكمل معاك.", note: "العميل سكت" } };
  const later = { now: () => Date.now() + 1_000 } as TurnDeps["clock"];
  const expire = (c: Seeded) =>
    su("update conversations set expires_at = now() - interval '1 second' where id = $1", [c.conversationId]);
  const janitor = () => runJanitor({ db, logger, enqueueTurn: async () => {} });

  test("is handed over once, with the message and the note, and no model call", async () => {
    const c = await seed((id) => ({
      ...followUp,
      alerts: { connectionId: id, to: ["team@example.test"], newConversation: false },
    }));
    const { d, alerts: queued, model } = deps([new AIMessage("تحب نحجز؟")], later);
    await say(c, "عايز كورس");
    await drainConversation(d, c.conversationId);
    expect((await conversation(c))?.status).toBe("waiting_input");
    expect((await conversation(c))?.expires_at).toBeInstanceOf(Date);
    await expire(c);
    await janitor();
    await drainConversation(d, c.conversationId);
    expect(await conversation(c)).toMatchObject({
      status: "handed_off",
      expires_at: null,
      handoff: { reason: "العميل سكت" },
    });
    const out = await su<{ text: string }>(
      "select payload->>'text' as text from messages where conversation_id = $1 and direction = 'out' order by seq",
      [c.conversationId],
    );
    expect(out.map((r) => r.text)).toEqual(["تحب نحجز؟", "هحولك لزميل يكمل معاك."]);
    const types = await su<{ type: string }>("select type from outbox_events where conversation_id = $1 order by seq", [
      c.conversationId,
    ]);
    expect(types.map((t) => t.type).slice(2)).toEqual(["message.created", "handoff.requested", "turn.completed"]);
    expect(queued.map((q) => q.kind)).toEqual(["handoff"]);
    expect(await deliver(queued[0] as StaffAlertJob)).toBe("sent");
    expect(model.calls).toHaveLength(1);
    await janitor();
    expect(await drainConversation(d, c.conversationId)).toMatchObject({ turns: 0 });
  });

  test("a reply that arrives with the timer wins", async () => {
    const c = await seed(() => followUp);
    const { d } = deps([new AIMessage("تحب نحجز؟"), new AIMessage("تمام")], later);
    await say(c, "عايز كورس");
    await drainConversation(d, c.conversationId);
    await expire(c);
    await janitor();
    await say(c, "أيوه");
    await drainConversation(d, c.conversationId);
    expect((await conversation(c))?.status).toBe("waiting_input");
    expect((await conversation(c))?.handoff).toBeNull();
  });

  test("without the setting, or in a test chat, nothing waits", async () => {
    for (const c of [await seed(), await seed(() => followUp, { mode: "emulator" })]) {
      const { d } = deps([new AIMessage("أهلًا")]);
      await say(c, "سلام");
      await drainConversation(d, c.conversationId);
      expect(await conversation(c)).toMatchObject({ status: "idle", expires_at: null });
    }
  });
});
