import { randomBytes } from "node:crypto";
import { Writable } from "node:stream";
import { AIMessage } from "@langchain/core/messages";
import { fakeModel } from "@langchain/core/testing";
import { pinTool } from "@wakeel/agents";
import { AgentSpec, emptyState, newId } from "@wakeel/contracts";
import {
  appendInboundEvent,
  createAgent,
  createDatabase,
  createWorkspace,
  type Database,
  listAgentRuns,
  listTurnEvents,
  putConfigValue,
  sql,
} from "@wakeel/db";
import { type StartedTestDatabase, startTestDatabase, superuserQuery } from "@wakeel/db/testing";
import { createLogger } from "@wakeel/telemetry";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { APPROVAL_EVENT, agentEventsChannel, turnInput } from "../src/agent/turn";
import { drainConversation, type TurnDeps } from "../src/turn/index";
import { fakeMcpEgress } from "./fake-mcp";

/**
 * ADR-079: an agent's turn in the worker against real Postgres. A message goes in; the reply is
 * stored and put in the outbox, the run's events are stored and published, the conversation memory
 * is in the checkpoint tables, and an approval pauses and resumes across two turns.
 */
let database: StartedTestDatabase;
let db: Database;
const logger = createLogger({
  service: "worker",
  level: "silent",
  destination: new Writable({ write: (_c, _e, d) => d() }),
});

beforeAll(async () => {
  database = await startTestDatabase();
  db = createDatabase({ url: database.urls.rw, maxConnections: 8 });
});

afterAll(async () => {
  await db?.close();
  await database?.stop();
});

const su = (q: string, params: unknown[]) => superuserQuery(database.urls, q, params);

const spec = AgentSpec.parse({
  specVersion: 1,
  name: "مساعد الكورسات",
  instructions: "Answer questions about the courses. Register leads only when the person asks.",
  model: { id: "gpt-6.1-terra" },
  tools: [
    {
      kind: "http",
      name: "create_lead",
      description: "Registers an interested customer in the CRM.",
      method: "POST",
      url: "https://crm.example.com/leads",
      input: { type: "object", properties: { name: { type: "string" } }, required: ["name"] },
      approval: "always",
    },
  ],
});

async function seed(agentSpec: AgentSpec = spec, mode: "emulator" | "live" = "emulator") {
  const userId = newId("usr");
  await su("insert into users (id, email, name) values ($1, $2, 'Builder')", [userId, `${userId}@example.test`]);
  const { workspace } = await createWorkspace(db, {
    name: "Agents",
    slug: `w-${randomBytes(4).toString("hex")}`,
    ownerUserId: userId,
  });
  const ws = workspace.id;
  const { botId } = await db.withWorkspace(ws, (tx) =>
    createAgent(tx, { name: "Courses", slug: "courses", spec: agentSpec, createdBy: userId }),
  );
  const ids = { ws, botId, connectionId: newId("conn"), endUserId: newId("eu"), conversationId: newId("conv") };
  await db.withWorkspace(ws, async (tx) => {
    await tx.execute(
      sql`insert into bridge_connections (id, workspace_id, bot_id, name, target) values (${ids.connectionId}, ${ws}, ${botId}, 'Studio', 'draft')`,
    );
    await tx.execute(
      sql`insert into end_users (id, workspace_id, bot_id, connection_id, external_id) values (${ids.endUserId}, ${ws}, ${botId}, ${ids.connectionId}, 'builder')`,
    );
    await tx.execute(sql`insert into conversations (id, workspace_id, bot_id, connection_id, end_user_id, external_id, mode, status, state, state_bytes)
      values (${ids.conversationId}, ${ws}, ${botId}, ${ids.connectionId}, ${ids.endUserId}, 'test-1', ${mode}, 'idle', ${JSON.stringify(emptyState())}::jsonb, 60)`);
  });
  return ids;
}

type Seeded = Awaited<ReturnType<typeof seed>>;

async function send(c: Seeded, text: string) {
  return db.withWorkspace(c.ws, async (tx) => {
    const message = { type: "text", text, format: "plain" };
    const e = await appendInboundEvent(tx, { conversationId: c.conversationId, kind: "message", payload: { message } });
    await tx.execute(sql`insert into messages (id, workspace_id, conversation_id, direction, type, payload)
      values (${newId("msg")}, ${c.ws}, ${c.conversationId}, 'in', 'text', ${JSON.stringify(message)}::jsonb)`);
    return e;
  });
}

function deps(
  model: ReturnType<typeof fakeModel>,
  http: unknown[] = [],
  extra: { egress?: NonNullable<TurnDeps["agents"]>["egress"]; keyring?: TurnDeps["keyring"] } = {},
) {
  const published: { channel: string; message: string }[] = [];
  const d: TurnDeps = {
    db,
    owner: `test-${randomBytes(3).toString("hex")}`,
    logger,
    enginePorts: () => {
      throw new Error("agents do not use the workflow engine");
    },
    publish: async (channel, message) => {
      published.push({ channel, message });
    },
    sleep: async () => {},
    heartbeatMs: 0,
    agents: {
      llm: { chatModel: async () => model as never },
      knowledge: () => ({ search: async () => ({ passages: [] }) }),
      code: () => ({ run: async () => ({ ok: true, value: null, patches: {}, said: [], logs: [] }) }),
      egress:
        extra.egress ??
        (async (request) => {
          http.push(request);
          return { status: 201, headers: {}, body: new TextEncoder().encode('{"id":"lead_1"}') };
        }),
    },
    ...(extra.keyring ? { keyring: extra.keyring } : {}),
  };
  return { d, published };
}

const botTexts = async (c: Seeded) =>
  (
    (await su(
      "select payload->>'text' as text from messages where conversation_id = $1 and direction = 'out' order by seq",
      [c.conversationId],
    )) as { text: string }[]
  ).map((r) => r.text);

describe("agent turns", () => {
  test("answers a message, streams it, stores it with its run events and remembers the conversation", async () => {
    const c = await seed();
    const model = fakeModel()
      .respond(new AIMessage("أهلاً! عندنا كورسات Revit وAutoCAD."))
      .respond(new AIMessage("قلتلك Revit وAutoCAD."));
    const { d, published } = deps(model);
    await send(c, "عندكم كورسات إيه؟");
    expect(await drainConversation(d, c.conversationId)).toMatchObject({ turns: 1, stopped: "drained" });

    expect(await botTexts(c)).toEqual(["أهلاً! عندنا كورسات Revit وAutoCAD."]);
    const outbox = (await su("select type from outbox_events where conversation_id = $1 order by seq", [
      c.conversationId,
    ])) as { type: string }[];
    expect(outbox.map((o) => o.type)).toEqual(["message.created", "turn.completed"]);
    expect(
      published.some((p) => p.channel === agentEventsChannel(c.conversationId) && p.message.includes("run_finished")),
    ).toBe(true);
    expect(published.some((p) => p.channel === `conversation-deltas:${c.conversationId}`)).toBe(true);

    const runs = await db.withWorkspace(c.ws, (tx) => listAgentRuns(tx, { botId: c.botId }));
    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({ status: "completed", mode: "emulator" });
    const events = await db.withWorkspace(c.ws, (tx) => listTurnEvents(tx, runs[0]?.turnId as string));
    expect(events.map((e) => e.type)).toEqual([
      "run_started",
      "step_started",
      "step_finished",
      "message",
      "run_finished",
    ]);
    const checkpoints = (await su("select count(*)::int as n from agent_checkpoints where thread_id = $1", [
      c.conversationId,
    ])) as { n: number }[];
    expect(checkpoints[0]?.n).toBeGreaterThan(0);

    await send(c, "فكرني تاني؟");
    await drainConversation(d, c.conversationId);
    // The second call saw the first exchange: the memory came back from Postgres.
    const seen = model.calls[1]?.messages.map((m) => m.text) ?? [];
    expect(seen).toContain("عندكم كورسات إيه؟");
    expect(seen).toContain("أهلاً! عندنا كورسات Revit وAutoCAD.");
    expect(await botTexts(c)).toHaveLength(2);
  });

  test("page cards: sent whole on the delta, stored as a card message right after the text (ADR-093)", async () => {
    const c = await seed();
    const documentId = newId("doc");
    const page = {
      url: "https://academy.example.test/ar/courses/facility-management",
      title: "دبلومة إدارة المرافق المعتمدة",
      image: "https://academy.example.test/img/fm.webp",
      kind: "course" as const,
      price: { amount: "12500", currency: "EGP" },
    };
    const withCards = AgentSpec.parse({
      ...spec,
      knowledge: [{ kbId: newId("kb"), name: "site", description: "The academy's website pages.", autoRetrieve: true }],
    });
    await db.withWorkspace(c.ws, (tx) =>
      tx.execute(sql`update agent_drafts set spec = ${JSON.stringify(withCards)}::jsonb where bot_id = ${c.botId}`),
    );
    const code = documentId.slice(-6);
    const model = fakeModel().respond(
      new AIMessage(`أنسب دبلومة ليك هي إدارة المرافق المعتمدة.\n[[card:${code}]]\nمدتها ثمانية أسابيع.`),
    );
    const { d, published } = deps(model);
    d.agents = {
      ...(d.agents as NonNullable<TurnDeps["agents"]>),
      knowledge: () => ({
        search: async () => ({
          passages: [{ title: page.title, text: "ثمانية أسابيع، 12,500 جنيه.", score: 0.9, documentId, page }],
        }),
      }),
    };
    await send(c, "عايز كورس إدارة مرافق");
    await drainConversation(d, c.conversationId);

    const rows = (await su(
      "select type, payload from messages where conversation_id = $1 and direction = 'out' order by seq",
      [c.conversationId],
    )) as { type: string; payload: Record<string, unknown> }[];
    expect(rows.map((r) => r.type)).toEqual(["text", "card"]);
    expect(rows[0]?.payload["text"]).toBe("أنسب دبلومة ليك هي إدارة المرافق المعتمدة.\nمدتها ثمانية أسابيع.");
    expect(rows[1]?.payload).toEqual({
      type: "card",
      title: page.title,
      subtitle: "12,500 EGP",
      imageUrl: page.image,
      actions: [{ type: "url", label: "academy.example.test", value: page.url }],
      source: { kind: "kb_page", documentId },
    });
    const outbox = (await su("select type from outbox_events where conversation_id = $1 order by seq", [
      c.conversationId,
    ])) as { type: string }[];
    expect(outbox.map((o) => o.type)).toEqual(["message.created", "message.created", "turn.completed"]);
    const deltas = published
      .filter((p) => p.channel === `conversation-deltas:${c.conversationId}`)
      .map((p) => JSON.parse(p.message) as { text?: string; cards?: unknown[] });
    expect(deltas.some((x) => x.cards?.length === 1)).toBe(true);
    expect(deltas.every((x) => !x.text?.includes("[[card"))).toBe(true);
  });

  test("pauses for approval in one turn and runs the action once when approved in the next", async () => {
    const c = await seed();
    const model = fakeModel()
      .respond(
        new AIMessage({
          content: "",
          tool_calls: [{ id: "call_lead", name: "create_lead", args: { name: "Mai" }, type: "tool_call" }],
        }),
      )
      .respond(new AIMessage("سجلتك يا مي."));
    const http: unknown[] = [];
    const { d } = deps(model, http);
    await send(c, "سجلني، اسمي مي");
    await drainConversation(d, c.conversationId);
    expect(http).toHaveLength(0);
    const waiting = (await su("select status from turns where conversation_id = $1", [c.conversationId])) as {
      status: string;
    }[];
    expect(waiting.map((t) => t.status)).toEqual(["waiting"]);

    await db.withWorkspace(c.ws, (tx) =>
      appendInboundEvent(tx, {
        conversationId: c.conversationId,
        kind: "event",
        payload: { name: APPROVAL_EVENT, payload: { decisions: [{ callId: "call_lead", decision: "approve" }] } },
      }),
    );
    await drainConversation(d, c.conversationId);
    expect(http).toHaveLength(1);
    expect(http[0]).toMatchObject({ url: "https://crm.example.com/leads", method: "POST", body: '{"name":"Mai"}' });
    expect(await botTexts(c)).toEqual(["سجلتك يا مي."]);
  });

  // ADR-128 step 3: a live channel has no one to approve, so the turn hands off instead of waiting.
  test("in a live conversation an action that needs approval hands off instead of waiting", async () => {
    const c = await seed(spec, "live");
    const model = fakeModel()
      .respond(
        new AIMessage({
          content: "",
          tool_calls: [{ id: "call_lead", name: "create_lead", args: { name: "Mai" }, type: "tool_call" }],
        }),
      )
      .respond(new AIMessage("زميل من الفريق هيكمل معاكي التسجيل."));
    const http: unknown[] = [];
    const { d } = deps(model, http);
    await send(c, "سجلني، اسمي مي");
    await drainConversation(d, c.conversationId);

    expect(http).toHaveLength(0);
    const turns = (await su("select status from turns where conversation_id = $1", [c.conversationId])) as {
      status: string;
    }[];
    expect(turns.map((t) => t.status)).toEqual(["handed_off"]);
    const [conv] = (await su("select status, handoff from conversations where id = $1", [c.conversationId])) as {
      status: string;
      handoff: { reason: string; summary: string } | null;
    }[];
    expect(conv?.handoff?.reason).toContain("create_lead");
    expect(await botTexts(c)).toEqual(["زميل من الفريق هيكمل معاكي التسجيل."]);
  });

  // ADR-128 step 2: the customer confirms on a card the runtime draws, and their "yes" runs it once.
  test("in a live conversation the customer confirms on a card, and their answer runs the action once", async () => {
    const confirming = AgentSpec.parse({
      ...spec,
      tools: [{ ...spec.tools[0], approval: "confirm", confirmText: "أسجّل بياناتك عند فريق المبيعات؟" }],
    });
    const c = await seed(confirming, "live");
    const model = fakeModel()
      .respond(
        new AIMessage({
          content: "",
          tool_calls: [{ id: "call_lead", name: "create_lead", args: { name: "Mai" }, type: "tool_call" }],
        }),
      )
      .respond(new AIMessage("تم، هيكلمك حد من المبيعات."));
    const http: unknown[] = [];
    const { d } = deps(model, http);
    await send(c, "سجلني، اسمي مي");
    await drainConversation(d, c.conversationId);

    expect(http).toHaveLength(0);
    const card = (await su(
      "select type, payload from messages where conversation_id = $1 and direction = 'out' order by seq",
      [c.conversationId],
    )) as { type: string; payload: { text: string; options: { label: string; value: string }[] } }[];
    expect(card.map((m) => m.type)).toEqual(["choice"]);
    expect(card[0]?.payload.text).toContain("أسجّل بياناتك عند فريق المبيعات؟");
    expect(card[0]?.payload.text).toContain("name: Mai");
    expect(card[0]?.payload.options.map((o) => o.label)).toEqual(["تأكيد", "إلغاء"]);

    await send(c, "أيوه");
    await drainConversation(d, c.conversationId);
    expect(http).toHaveLength(1);
    expect(http[0]).toMatchObject({ url: "https://crm.example.com/leads", body: '{"name":"Mai"}' });
    const turns = (await su("select status from turns where conversation_id = $1 order by started_at", [
      c.conversationId,
    ])) as { status: string }[];
    expect(turns.map((t) => t.status)).toEqual(["waiting", "completed"]);
    expect((await botTexts(c)).at(-1)).toBe("تم، هيكلمك حد من المبيعات.");
  });

  test("fails a turn clearly when the model cannot be reached, and the next message still works", async () => {
    const c = await seed();
    const broken = fakeModel().alwaysThrow(new Error("401 invalid key"));
    const { d } = deps(broken);
    await send(c, "hi");
    await drainConversation(d, c.conversationId);
    const outbox = (await su("select type, payload from outbox_events where conversation_id = $1 order by seq", [
      c.conversationId,
    ])) as { type: string; payload: { data: { code?: string } } }[];
    expect(outbox.map((o) => o.type)).toEqual(["error", "turn.completed"]);
    expect(outbox[0]?.payload.data.code).toBe("turn_failed");
    const runs = await db.withWorkspace(c.ws, (tx) => listAgentRuns(tx, { botId: c.botId, status: "failed" }));
    expect(runs).toHaveLength(1);
  });
});

describe("a suspended workspace (ADR-098 §4)", () => {
  test("refuses a queued turn with the suspension code, without calling the model", async () => {
    const c = await seed();
    await su(
      `insert into subscriptions (id, owner_id, plan_key, plan_version, interval, status,
         current_period_start, current_period_end, suspended_at, suspended_reason)
       values ($1, $2, 'business', 1, 'monthly', 'suspended', now(), now() + interval '30 days', now(), 'Abuse report 7.')`,
      [newId("sub"), c.ws],
    );
    let modelCalls = 0;
    const counting = fakeModel().alwaysThrow(new Error("must not be called"));
    const original = counting.invoke.bind(counting);
    counting.invoke = (async (...args: Parameters<typeof original>) => {
      modelCalls++;
      return original(...args);
    }) as typeof counting.invoke;
    const { d } = deps(counting);
    await send(c, "hello");
    await drainConversation(d, c.conversationId);

    const outbox = (await su("select type, payload from outbox_events where conversation_id = $1 order by seq", [
      c.conversationId,
    ])) as { type: string; payload: { data: { code?: string; message?: string } } }[];
    expect(outbox.map((o) => o.type)).toEqual(["error", "turn.completed"]);
    expect(outbox[0]?.payload.data).toMatchObject({
      code: "workspace_suspended",
      message: "This workspace is suspended",
    });
    expect(modelCalls).toBe(0);
    expect(await botTexts(c)).toEqual([]);
  });
});

describe("turnInput", () => {
  const event = (kind: string, payload: Record<string, unknown>, seq = 1) =>
    ({ id: newId("evt"), seq, kind, payload, receivedAt: new Date(), processedAt: null }) as never;

  test("joins consecutive text messages and describes non-text ones", () => {
    expect(
      turnInput([
        event("message", { message: { type: "text", text: "أهلاً" } }),
        event("message", { message: { type: "image", url: "https://x.test/a.png", caption: "الشهادة" } }, 2),
      ]),
    ).toEqual({ kind: "message", text: "أهلاً\n[The user sent an image: الشهادة]", context: { user: {} } });
  });

  test("reads approval decisions and ignores what it cannot answer", () => {
    expect(
      turnInput([
        event("event", { name: APPROVAL_EVENT, payload: { decisions: [{ callId: "c1", decision: "reject" }] } }),
      ]),
    ).toEqual({
      kind: "approval",
      decisions: [{ callId: "c1", decision: "reject" }],
    });
    expect(turnInput([event("event", { name: APPROVAL_EVENT, payload: {} })])).toBeUndefined();
    expect(turnInput([event("user_update", {})])).toBeUndefined();
    expect(turnInput([])).toBeUndefined();
  });
});

describe("MCP tools (ADR-109)", () => {
  const TOKEN = "ihub-live-5c4b3a2918f7e6d5";
  const keyring = { current: { version: 1, key: new Uint8Array(randomBytes(32)) } };
  const mcpSpec = AgentSpec.parse({
    specVersion: 1,
    name: "مساعد",
    instructions: "أنت مساعد موظفي الشركة. أجب من الأدوات فقط ولا تخترع أرقامًا.",
    model: { id: "gpt-6.1-terra" },
    tools: [
      {
        kind: "mcp",
        name: "insights",
        description: "Marketing and sales figures from the Insights Hub.",
        // This test is about calling through egress, not approval (ADR-128 would ask for one).
        approval: "never",
        url: "https://insights.example.com/mcp",
        headers: { Authorization: { secret: "INSIGHTS_TOKEN" } },
        allow: ["insights_read"],
        pinned: [
          pinTool({
            name: "insights_read",
            description: "Reads one surface of the hub for a period.",
            inputSchema: {
              type: "object",
              properties: { surface: { type: "string" }, period: { type: "string" } },
              required: ["surface"],
            },
          }),
        ],
        resultChars: 1000,
      },
    ],
  });

  test("a turn calls a pinned tool through egress without listing, and no secret reaches the model or the trace", async () => {
    const c = await seed(mcpSpec);
    await db.withWorkspace(c.ws, (tx) =>
      putConfigValue(tx, keyring, {
        workspaceId: c.ws,
        botId: c.botId,
        env: "draft",
        key: "INSIGHTS_TOKEN",
        value: `Bearer ${TOKEN}`,
        isSecret: true,
        userId: null,
      }),
    );
    // The server repeats the credential it was sent and returns a long report.
    const fake = fakeMcpEgress((_tool, args, headers) => ({
      content: [
        {
          type: "text",
          text: JSON.stringify({ args, seenAuth: headers["Authorization"], rows: Array(300).fill("صف") }),
        },
      ],
    }));
    const model = fakeModel()
      .respond(
        new AIMessage({
          content: "",
          tool_calls: [
            {
              id: "call_ih",
              name: "insights_insights_read",
              args: { surface: "sales", period: "this_month" },
              type: "tool_call",
            },
          ],
        }),
      )
      .respond(new AIMessage("المبيعات هذا الشهر ٣٠٠ صف."));
    const { d } = deps(model, [], { egress: fake.egress, keyring });
    await send(c, "كام مبيعات الشهر ده؟");
    await drainConversation(d, c.conversationId);

    expect(fake.methods()).toEqual(["initialize", "notifications/initialized", "tools/call"]);
    expect(fake.requests.every((r) => r.url === "https://insights.example.com/mcp" && r.workspaceId === c.ws)).toBe(
      true,
    );
    expect(fake.requests[2]?.headers["Authorization"]).toBe(`Bearer ${TOKEN}`);
    expect(fake.requests[2]?.rpc.params).toMatchObject({
      name: "insights_read",
      arguments: { surface: "sales", period: "this_month" },
    });
    expect(await botTexts(c)).toEqual(["المبيعات هذا الشهر ٣٠٠ صف."]);

    const runs = await db.withWorkspace(c.ws, (tx) => listAgentRuns(tx, { botId: c.botId }));
    const events = await db.withWorkspace(c.ws, (tx) => listTurnEvents(tx, runs[0]?.turnId as string));
    const finished = events.find((e) => e.type === "tool_finished");
    expect(finished).toMatchObject({ tool: "insights_insights_read", ok: true });
    // What the model read is in the conversation memory; what people see is in the run's events.
    const memory = JSON.stringify(
      await su(
        `select convert_from(value, 'UTF8') as v from agent_checkpoint_writes where thread_id = $1
         union all select convert_from(checkpoint, 'UTF8') from agent_checkpoints where thread_id = $1`,
        [c.conversationId],
      ),
    );
    expect(memory).toContain("seenAuth");
    expect(memory).not.toContain(TOKEN);
    expect(memory).toContain("•••");
    expect(memory).toContain("more items: ask for a narrower result");
    expect(JSON.stringify(events)).not.toContain(TOKEN);
  });
});
