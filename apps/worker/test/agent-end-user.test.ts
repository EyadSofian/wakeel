import { randomBytes } from "node:crypto";
import { Writable } from "node:stream";
import { AIMessage, HumanMessage, ToolMessage } from "@langchain/core/messages";
import { fakeModel } from "@langchain/core/testing";
import { AgentSpec, type AgentSpecInput, emptyState, type Json, newId } from "@wakeel/contracts";
import {
  appendInboundEvent,
  createAgent,
  createDatabase,
  createWorkspace,
  type Database,
  type Keyring,
  putEndUserCredential,
  sql,
  upsertEndUser,
} from "@wakeel/db";
import { type StartedTestDatabase, startTestDatabase, superuserQuery } from "@wakeel/db/testing";
import { createLogger } from "@wakeel/telemetry";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import type { EgressRequest } from "../src/agent/ports";
import { drainConversation, type TurnDeps } from "../src/turn/index";

/**
 * ADR-107 against real Postgres: the host's user data reaches the model as data in the turn's
 * message; the end user's credential reaches only the HTTP header that asks for it, and nothing the
 * platform stores or logs; the handoff carries the model's summary.
 */
let database: StartedTestDatabase;
let db: Database;
const lines: string[] = [];
const logger = createLogger({
  service: "worker",
  level: "debug",
  destination: new Writable({
    write: (chunk, _e, done) => {
      lines.push(String(chunk));
      done();
    },
  }),
});
const keyring: Keyring = { current: { version: 1, key: new Uint8Array(randomBytes(32)) } };
const CANARY = "eyJhbGciOiJIUzI1NiJ9.canary-identity-4b8e.sig";

beforeAll(async () => {
  database = await startTestDatabase();
  db = createDatabase({ url: database.urls.rw, maxConnections: 8 });
});

afterAll(async () => {
  await db?.close();
  await database?.stop();
});

const su = (q: string, params: unknown[] = []) => superuserQuery(database.urls, q, params);

const studioTool = {
  kind: "http",
  name: "studio_overview",
  description: "Reads the signed-in person's courses from the studio.",
  method: "GET",
  url: "https://studio.example.com/api/assistant/tools/overview",
  headers: { "X-Assistant-Identity": { endUser: "credential", prefix: "Bearer " } },
} as const;

const agentSpec = (tools: AgentSpecInput["tools"] = [studioTool]) =>
  AgentSpec.parse({
    specVersion: 1,
    name: "رفيق",
    instructions: "Help the person build their course in the studio, one step at a time.",
    model: { id: "gpt-6.1-terra" },
    tools,
  });

async function seed(spec: AgentSpec, opts: { credential?: string; patch?: Record<string, Json> } = {}) {
  const userId = newId("usr");
  await su("insert into users (id, email, name) values ($1, $2, 'Builder')", [userId, `${userId}@example.test`]);
  const { workspace } = await createWorkspace(db, {
    name: "Studio",
    slug: `s-${randomBytes(4).toString("hex")}`,
    ownerUserId: userId,
  });
  const ws = workspace.id;
  const { botId } = await db.withWorkspace(ws, (tx) =>
    createAgent(tx, { name: "Rafiq", slug: "rafiq", spec, createdBy: userId }),
  );
  const connectionId = newId("conn");
  const conversationId = newId("conv");
  const endUserId = await db.withWorkspace(ws, async (tx) => {
    await tx.execute(
      sql`insert into bridge_connections (id, workspace_id, bot_id, name, target) values (${connectionId}, ${ws}, ${botId}, 'Studio', 'draft')`,
    );
    const user = await upsertEndUser(tx, {
      connectionId,
      botId,
      externalId: "studio_42",
      patch: opts.patch ?? { name: "مي أحمد", locale: "ar-EG", role: "designer" },
    });
    await tx.execute(sql`insert into conversations (id, workspace_id, bot_id, connection_id, end_user_id, external_id, mode, status, state, state_bytes)
      values (${conversationId}, ${ws}, ${botId}, ${connectionId}, ${user.id}, 'v_12_42', 'emulator', 'idle', ${JSON.stringify(emptyState())}::jsonb, 60)`);
    if (opts.credential)
      await putEndUserCredential(tx, keyring, {
        workspaceId: ws,
        endUserId: user.id,
        connectionId,
        value: opts.credential,
        expiresAt: new Date(Date.now() + 3_600_000),
      });
    return user.id;
  });
  return { ws, botId, conversationId, endUserId };
}

type Seeded = Awaited<ReturnType<typeof seed>>;

const send = (c: Seeded, text: string, metadata?: Record<string, Json>) =>
  db.withWorkspace(c.ws, async (tx) => {
    const message = { type: "text", text, format: "plain" };
    await tx.execute(sql`insert into messages (id, workspace_id, conversation_id, direction, type, payload)
      values (${newId("msg")}, ${c.ws}, ${c.conversationId}, 'in', 'text', ${JSON.stringify(message)}::jsonb)`);
    return appendInboundEvent(tx, {
      conversationId: c.conversationId,
      kind: "message",
      payload: { message, ...(metadata ? { metadata } : {}) },
    });
  });

function deps(model: ReturnType<typeof fakeModel>, egressBody = '{"courses":2}') {
  const http: EgressRequest[] = [];
  const d: TurnDeps = {
    db,
    owner: `test-${randomBytes(3).toString("hex")}`,
    logger,
    keyring,
    enginePorts: () => {
      throw new Error("agents do not use the workflow engine");
    },
    publish: async () => {},
    sleep: async () => {},
    heartbeatMs: 0,
    agents: {
      llm: { chatModel: async () => model as never },
      knowledge: () => ({ search: async () => ({ passages: [] }) }),
      code: () => ({ run: async () => ({ ok: true, value: null, patches: {}, said: [], logs: [] }) }),
      egress: async (request) => {
        http.push(request);
        return { status: 200, headers: {}, body: new TextEncoder().encode(egressBody) };
      },
    },
  };
  return { d, http };
}

const callTool = (name: string, args: Record<string, unknown> = {}) =>
  new AIMessage({ content: "", tool_calls: [{ id: `call_${name}`, name, args, type: "tool_call" }] });

/**
 * Every text, json and bytea column of every tenant table, searched as the superuser (RLS bypassed)
 * in one query: one round trip per scan, so the check stays fast however many tables there are.
 */
async function tablesHolding(needle: string): Promise<string[]> {
  const columns = (await su(
    `select c.table_name, c.column_name, c.data_type from information_schema.columns c
     where c.table_schema = 'public'
       and exists (select 1 from information_schema.columns w
                   where w.table_schema = 'public' and w.table_name = c.table_name and w.column_name = 'workspace_id')
       and c.data_type in ('text', 'jsonb', 'json', 'bytea', 'character varying', 'ARRAY')
     order by c.table_name, c.column_name`,
  )) as { table_name: string; column_name: string; data_type: string }[];
  expect(columns.length).toBeGreaterThan(20);
  const quote = (name: string) => `"${name.replace(/"/g, '""')}"`;
  const hits = columns.map((col) => {
    const ref = quote(col.column_name);
    const where =
      col.data_type === "bytea"
        ? `position(convert_to($1::text, 'UTF8') in ${ref}) > 0`
        : `${ref}::text like '%' || $1::text || '%'`;
    const label = `${col.table_name}.${col.column_name}`.replace(/'/g, "''");
    return `select '${label}' as hit where exists (select 1 from ${quote(col.table_name)} where ${where})`;
  });
  const rows = (await su(hits.join("\nunion all\n"), [needle])) as { hit: string }[];
  return rows.map((r) => r.hit).sort();
}

describe("ADR-107 §1 end-user context", () => {
  test("the user's data and the message metadata reach the model as data, once, and never the system prompt", async () => {
    const c = await seed(agentSpec([]));
    const model = fakeModel().respond(new AIMessage("أهلاً يا مي.")).respond(new AIMessage("تمام."));
    const { d } = deps(model);
    await send(c, "أهلاً", { page: { path: "/videos/12", title: "المشهد ٣" } });
    await drainConversation(d, c.conversationId);
    await send(c, "شكراً", { page: { path: "/videos/12", title: "المشهد ٣" } });
    await drainConversation(d, c.conversationId);

    const first = model.calls[0]?.messages ?? [];
    const human = first.find((m) => HumanMessage.isInstance(m))?.text ?? "";
    expect(human.startsWith("<user_context")).toBe(true);
    expect(human).toContain('"name":"مي أحمد"');
    expect(human).toContain('"role":"designer"');
    expect(human).toContain('"path":"/videos/12"');
    expect(human.endsWith("أهلاً")).toBe(true);
    const system = first.find((m) => m.getType() === "system")?.text ?? "";
    expect(system).not.toContain("مي أحمد");
    expect(system).not.toContain("/videos/12");

    // Unchanged on the next turn: not sent again.
    const humans = (model.calls[1]?.messages ?? []).filter((m) => HumanMessage.isInstance(m)).map((m) => m.text);
    expect(humans.at(-1)).toBe("شكراً");
  });
});

describe("ADR-107 §2 end-user credential", () => {
  test("goes only into the header that asks for it; nothing stored or logged holds it; an echo is redacted", async () => {
    lines.length = 0;
    const c = await seed(agentSpec(), { credential: CANARY });
    const model = fakeModel().respond(callTool("studio_overview")).respond(new AIMessage("عندك دورتين في الاستوديو."));
    // A host that reflects the header in its answer must not leak it to the model.
    const { d, http } = deps(model, JSON.stringify({ courses: 2, debug: `identity Bearer ${CANARY}` }));
    await send(c, "عندي كام دورة؟");
    await drainConversation(d, c.conversationId);

    expect(http).toHaveLength(1);
    expect(http[0]?.headers["X-Assistant-Identity"]).toBe(`Bearer ${CANARY}`);
    expect(http[0]?.url).toBe("https://studio.example.com/api/assistant/tools/overview");

    const toolResult = (model.calls[1]?.messages ?? []).find((m) => ToolMessage.isInstance(m));
    expect(String(toolResult?.content)).toContain("[redacted]");
    for (const call of model.calls)
      for (const m of call.messages) expect(JSON.stringify(m.content)).not.toContain("canary-identity");

    // The scanner finds what is there (a control), and the credential is nowhere.
    expect(await tablesHolding("studio_42")).toContain("end_users.external_id");
    expect(await tablesHolding("عندك دورتين")).toEqual(expect.arrayContaining(["messages.payload"]));
    expect(await tablesHolding("canary-identity")).toEqual([]);
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.join("\n")).not.toContain("canary-identity");
  });

  test("without a credential the tool fails as a value the model can tell the user about", async () => {
    const c = await seed(agentSpec());
    const model = fakeModel()
      .respond(callTool("studio_overview"))
      .respond(new AIMessage("لازم تسجّل الدخول تاني في الاستوديو."));
    const { d, http } = deps(model);
    await send(c, "عندي كام دورة؟");
    await drainConversation(d, c.conversationId);

    expect(http).toHaveLength(0);
    const toolResult = (model.calls[1]?.messages ?? []).find((m) => ToolMessage.isInstance(m));
    expect(String(toolResult?.content)).toContain("not signed in");
    const turns = (await su("select status from turns where conversation_id = $1", [c.conversationId])) as {
      status: string;
    }[];
    expect(turns.map((t) => t.status)).toEqual(["completed"]);
  });
});

describe("ADR-107 §3 handoff summary", () => {
  test("the model's summary reaches the handoff event and the conversation", async () => {
    const c = await seed(
      agentSpec([{ kind: "handoff", name: "talk_to_human", description: "Passes the chat to a person when asked." }]),
    );
    const summary = "مي عايزة تسترد فلوس دورة Revit، اتأكدت من رقم الطلب 5678.";
    const model = fakeModel()
      .respond(callTool("talk_to_human", { reason: "Refund request", summary }))
      .respond(new AIMessage("هحوّلك لحد من الفريق."));
    const { d } = deps(model);
    await send(c, "عايزة أسترد فلوسي");
    await drainConversation(d, c.conversationId);

    const outbox = (await su(
      "select payload from outbox_events where conversation_id = $1 and type = 'handoff.requested'",
      [c.conversationId],
    )) as { payload: { data: { reason: string; summary: string } } }[];
    expect(outbox[0]?.payload.data).toMatchObject({ reason: "Refund request", summary });
    const conv = (await su("select handoff from conversations where id = $1", [c.conversationId])) as {
      handoff: { summary: string };
    }[];
    expect(conv[0]?.handoff.summary).toBe(summary);
  });
});

describe("ADR-110 §3 bound tool fields", () => {
  const saveAnswer = {
    kind: "http",
    name: "save_answer",
    description: "Saves the trainee's answer to one survey question.",
    // This suite is about bound fields, not approval (ADR-128 would ask for one on a POST).
    approval: "never",
    method: "POST",
    url: "https://hub.example.com/agent/v1/conversations/{conversationId}/answers",
    input: { type: "object", properties: { answer: { type: "string" } }, required: ["answer"] },
    bind: {
      conversationId: { endUser: "attribute", key: "chatwootConversationId" },
      phone: { endUser: "phone" },
      thread: { endUser: "conversation" },
    },
  } as const;

  test("attributes the Bridge stored fill the bound fields; another workspace's user never does", async () => {
    // A second workspace whose user has another conversation id and phone: none of it may leak in.
    await seed(agentSpec([saveAnswer]), { patch: { phone: "+201000000002", chatwootConversationId: 9002 } });
    const c = await seed(agentSpec([saveAnswer]), {
      patch: { name: "مي", phone: "+201000000001", chatwootConversationId: 4821 },
    });
    const model = fakeModel()
      // The model tries to answer for another conversation; the bound value wins.
      .respond(callTool("save_answer", { answer: "ممتاز", conversationId: 9002, phone: "+201000000002" }))
      .respond(new AIMessage("شكراً، اتسجل ردك."));
    const { d, http } = deps(model);
    await send(c, "ممتاز");
    await drainConversation(d, c.conversationId);

    expect(http).toHaveLength(1);
    expect(http[0]?.url).toBe("https://hub.example.com/agent/v1/conversations/4821/answers");
    expect(JSON.parse(http[0]?.body ?? "")).toEqual({
      answer: "ممتاز",
      phone: "+201000000001",
      thread: "v_12_42",
    });
  });

  test("a missing attribute fails the call with its code in the trace, and the turn completes", async () => {
    const c = await seed(agentSpec([saveAnswer]), { patch: { phone: "+201000000001" } });
    const model = fakeModel()
      .respond(callTool("save_answer", { answer: "ممتاز" }))
      .respond(new AIMessage("مش قادر أسجل ردك دلوقتي، هبلغ الفريق."));
    const { d, http } = deps(model);
    await send(c, "ممتاز");
    await drainConversation(d, c.conversationId);

    expect(http).toHaveLength(0);
    const events = (await su("select event from agent_events where conversation_id = $1 order by seq", [
      c.conversationId,
    ])) as { event: { type: string; error?: { code: string; title: string } } }[];
    const finished = events.map((e) => e.event).find((e) => e.type === "tool_finished");
    expect(finished?.error).toMatchObject({
      code: "agent_bound_field_missing",
      title: "This conversation has no chatwootConversationId from its channel",
    });
    const turns = (await su("select status from turns where conversation_id = $1", [c.conversationId])) as {
      status: string;
    }[];
    expect(turns.map((t) => t.status)).toEqual(["completed"]);
  });
});
