import { randomBytes } from "node:crypto";
import { AgentSpec, emptyState, newId } from "@wakeel/contracts";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, inject, test } from "vitest";
import {
  agentActivity,
  agentReferenceIssues,
  agentSpecFor,
  CHECKPOINTS_KEPT,
  createAgent,
  createDatabase,
  createWorkspace,
  type Database,
  deleteCheckpointThread,
  getAgentDraft,
  getCheckpoint,
  insertAgentEvents,
  listAgentRuns,
  listCheckpoints,
  listCheckpointWrites,
  listTurnEvents,
  loadAgentVersion,
  publishAgent,
  putCheckpoint,
  putCheckpointWrites,
  saveAgentDraft,
  sql,
} from "../src/index";

/** ADR-079, migration 0025: agent drafts, versions, checkpoints and run events against real Postgres. */
const urls = inject("db");
let db: Database;
let su: pg.Client;

beforeAll(async () => {
  db = createDatabase({ url: urls.rw, maxConnections: 4 });
  su = new pg.Client({ connectionString: urls.superuser });
  await su.connect();
});

afterAll(async () => {
  await su?.end();
  await db?.close();
});

const spec = (name = "مساعد المبيعات") =>
  AgentSpec.parse({
    specVersion: 1,
    name,
    instructions: "Answer questions about engineering courses from the knowledge base only.",
    model: { id: "gpt-6.1-terra" },
  });

/** A workspace with an agent and one emulator conversation. */
async function agentWorkspace() {
  const userId = newId("usr");
  await su.query("insert into users (id, email, name) values ($1, $2, 'Builder')", [userId, `${userId}@example.test`]);
  const { workspace } = await createWorkspace(db, {
    name: "Agents",
    slug: `a-${randomBytes(4).toString("hex")}`,
    ownerUserId: userId,
  });
  const ws = workspace.id;
  const { botId, draft } = await db.withWorkspace(ws, (tx) =>
    createAgent(tx, { name: "مساعد", slug: "sales", spec: spec(), createdBy: userId }),
  );
  const ids = {
    ws,
    userId,
    botId,
    draft,
    connectionId: newId("conn"),
    endUserId: newId("eu"),
    conversationId: newId("conv"),
  };
  await db.withWorkspace(ws, async (tx) => {
    await tx.execute(sql`insert into bridge_connections (id, workspace_id, bot_id, name, target)
      values (${ids.connectionId}, ${ws}, ${botId}, 'Studio', 'draft')`);
    await tx.execute(sql`insert into end_users (id, workspace_id, bot_id, connection_id, external_id, attributes)
      values (${ids.endUserId}, ${ws}, ${botId}, ${ids.connectionId}, 'builder', '{}')`);
    await tx.execute(sql`insert into conversations (id, workspace_id, bot_id, connection_id, end_user_id, external_id, mode, state, state_bytes)
      values (${ids.conversationId}, ${ws}, ${botId}, ${ids.connectionId}, ${ids.endUserId}, 'c1', 'emulator',
        ${JSON.stringify(emptyState())}::jsonb, 2)`);
  });
  return ids;
}

const bytes = (...n: number[]) => new Uint8Array(n);
const checkpoint = (threadId: string, id: string) => ({
  threadId,
  ns: "",
  id,
  parentId: null,
  checkpointType: "json",
  checkpoint: bytes(1, 2, 3),
  metadataType: "json",
  metadata: bytes(4),
});

describe("agent drafts and versions", () => {
  test("creates, saves with a revision check, publishes and loads the spec", async () => {
    const a = await agentWorkspace();
    expect(a.draft.rev).toBe(0);
    expect(a.draft.spec.name).toBe("مساعد المبيعات");

    const saved = await db.withWorkspace(a.ws, (tx) =>
      saveAgentDraft(tx, { botId: a.botId, expectedRev: 0, spec: { ...spec("Sales v2") }, userId: a.userId }),
    );
    expect(saved.rev).toBe(1);
    await expect(
      db.withWorkspace(a.ws, (tx) =>
        saveAgentDraft(tx, { botId: a.botId, expectedRev: 0, spec: spec(), userId: a.userId }),
      ),
    ).rejects.toMatchObject({ code: "revision_conflict", current: { rev: 1 } });
    await expect(
      db.withWorkspace(a.ws, (tx) =>
        saveAgentDraft(tx, { botId: a.botId, expectedRev: 1, spec: { specVersion: 1 }, userId: a.userId }),
      ),
    ).rejects.toThrow();

    const version = await db.withWorkspace(a.ws, (tx) =>
      publishAgent(tx, { botId: a.botId, label: "First", userId: a.userId }),
    );
    expect(version.number).toBe(1);
    expect(version.definitionHash).toMatch(/^[0-9a-f]{64}$/);
    const loaded = await db.withWorkspace(a.ws, (tx) => loadAgentVersion(tx, version.id));
    expect(loaded.name).toBe("Sales v2");
    expect(await db.withWorkspace(a.ws, (tx) => agentSpecFor(tx, a.botId, version.id))).toMatchObject({
      name: "Sales v2",
    });
    expect(await db.withWorkspace(a.ws, (tx) => agentSpecFor(tx, a.botId, null))).toMatchObject({ name: "Sales v2" });
    const again = await db.withWorkspace(a.ws, (tx) =>
      publishAgent(tx, { botId: a.botId, label: "Second", userId: null }),
    );
    expect(again.number).toBe(2);
  });

  test("refuses to publish a spec that points at another bot's knowledge base or table", async () => {
    const a = await agentWorkspace();
    const foreign = AgentSpec.parse({
      ...spec(),
      knowledge: [{ kbId: newId("kb"), name: "faq", description: "Questions customers ask about the courses." }],
      tools: [
        { kind: "table", name: "prices", description: "Prices of the courses per country.", tableId: newId("tbl") },
      ],
    });
    await db.withWorkspace(a.ws, (tx) =>
      saveAgentDraft(tx, { botId: a.botId, expectedRev: 0, spec: foreign, userId: null }),
    );
    const issues = await db.withWorkspace(a.ws, (tx) => agentReferenceIssues(tx, a.botId, foreign));
    expect(issues.map((i) => i.code)).toEqual(["unknown_knowledge_base", "unknown_table"]);
    await expect(
      db.withWorkspace(a.ws, (tx) => publishAgent(tx, { botId: a.botId, label: "Bad", userId: null })),
    ).rejects.toMatchObject({ code: "definition_invalid" });
  });
});

describe("checkpoints", () => {
  test("stores, finds the newest, keeps first regular writes and prunes old checkpoints", async () => {
    const a = await agentWorkspace();
    const t = a.conversationId;
    await db.withWorkspace(a.ws, async (tx) => {
      for (let i = 0; i < CHECKPOINTS_KEPT + 3; i++)
        await putCheckpoint(tx, checkpoint(t, `cp-${String(i).padStart(3, "0")}`));
      await putCheckpointWrites(tx, [
        {
          threadId: t,
          ns: "",
          checkpointId: "cp-014",
          taskId: "task",
          taskPath: "",
          idx: 0,
          channel: "messages",
          valueType: "json",
          value: bytes(1),
        },
        {
          threadId: t,
          ns: "",
          checkpointId: "cp-014",
          taskId: "task",
          taskPath: "",
          idx: -3,
          channel: "__interrupt__",
          valueType: "json",
          value: bytes(5),
        },
      ]);
      await putCheckpointWrites(tx, [
        {
          threadId: t,
          ns: "",
          checkpointId: "cp-014",
          taskId: "task",
          taskPath: "",
          idx: 0,
          channel: "messages",
          valueType: "json",
          value: bytes(2),
        },
        {
          threadId: t,
          ns: "",
          checkpointId: "cp-014",
          taskId: "task",
          taskPath: "",
          idx: -3,
          channel: "__interrupt__",
          valueType: "json",
          value: bytes(6),
        },
      ]);
    });
    await db.withWorkspace(a.ws, async (tx) => {
      expect((await getCheckpoint(tx, t, ""))?.id).toBe("cp-014");
      expect(Array.from((await getCheckpoint(tx, t, "", "cp-014"))?.checkpoint ?? [])).toEqual([1, 2, 3]);
      expect(await getCheckpoint(tx, t, "", "cp-000")).toBeUndefined();
      expect(await listCheckpoints(tx, { threadId: t })).toHaveLength(CHECKPOINTS_KEPT);
      expect((await listCheckpoints(tx, { threadId: t, before: "cp-010", limit: 2 })).map((c) => c.id)).toEqual([
        "cp-009",
        "cp-008",
      ]);
      const writes = await listCheckpointWrites(tx, t, "", "cp-014");
      expect(writes.map((w) => [w.idx, w.value[0]]).sort()).toEqual([
        [-3, 6],
        [0, 1],
      ]);
      await deleteCheckpointThread(tx, t);
      expect(await getCheckpoint(tx, t, "")).toBeUndefined();
    });
  });
});

describe("run events", () => {
  test("stores a turn's events in order without tokens and summarises the runs", async () => {
    const a = await agentWorkspace();
    const turnId = newId("turn");
    const at = "2026-12-10T10:00:00.000Z";
    await db.withWorkspace(a.ws, async (tx) => {
      const next = await insertAgentEvents(tx, {
        botId: a.botId,
        conversationId: a.conversationId,
        turnId,
        fromSeq: 0,
        events: [
          { type: "step_started", at, stepId: "main:1", agent: "main", model: "gpt-6.1-terra" },
          { type: "token", stepId: "main:1", agent: "main", text: "أهلاً" },
          {
            type: "tool_finished",
            at,
            callId: "c1",
            agent: "main",
            tool: "search_courses",
            ms: 300,
            ok: false,
            output: "{}",
            error: { code: "tool_failed", title: "x", fix: "" },
          },
          { type: "run_finished", at, ms: 2400, status: "completed", tokens: { input: 900, output: 40 } },
        ],
      });
      expect(next).toBe(3);
    });
    const events = await db.withWorkspace(a.ws, (tx) => listTurnEvents(tx, turnId));
    expect(events.map((e) => e.type)).toEqual(["step_started", "tool_finished", "run_finished"]);
    const runs = await db.withWorkspace(a.ws, (tx) => listAgentRuns(tx, { botId: a.botId }));
    expect(runs[0]).toMatchObject({
      turnId,
      status: "completed",
      ms: 2400,
      toolCalls: 1,
      errors: 1,
      mode: "emulator",
      tokens: { input: 900, output: 40 },
    });
    expect(await db.withWorkspace(a.ws, (tx) => listAgentRuns(tx, { botId: a.botId, status: "failed" }))).toHaveLength(
      1,
    );
  });
});

describe("tenant isolation", () => {
  test("another workspace sees and changes none of an agent's drafts, checkpoints or events", async () => {
    const a = await agentWorkspace();
    const b = await agentWorkspace();
    await db.withWorkspace(a.ws, (tx) => putCheckpoint(tx, checkpoint(a.conversationId, "cp-a")));
    for (const [owner, other] of [
      [a, b],
      [b, a],
    ] as const) {
      await db.withWorkspace(other.ws, async (tx) => {
        await expect(getAgentDraft(tx, owner.botId)).rejects.toMatchObject({ code: "not_found" });
        expect(await getCheckpoint(tx, owner.conversationId, "")).toBeUndefined();
        expect(await listAgentRuns(tx, { botId: owner.botId })).toEqual([]);
      });
      await expect(
        db.withWorkspace(other.ws, (tx) =>
          saveAgentDraft(tx, { botId: owner.botId, expectedRev: 0, spec: spec(), userId: null }),
        ),
      ).rejects.toMatchObject({ code: "not_found" });
      // Writing into the other tenant's conversation is refused by the policy and the foreign key.
      await expect(
        db.withWorkspace(other.ws, (tx) => putCheckpoint(tx, checkpoint(owner.conversationId, "cp-x"))),
      ).rejects.toThrow();
    }
  });
});

describe("agent activity (home cards)", () => {
  /** A turn in a new conversation of the given mode, started `daysAgo` days ago with `status`. */
  async function turn(t: Awaited<ReturnType<typeof agentWorkspace>>, mode: string, daysAgo: number, status: string) {
    const conv = newId("conv");
    const event = newId("evt");
    await db.withWorkspace(t.ws, async (tx) => {
      await tx.execute(sql`insert into conversations (id, workspace_id, bot_id, connection_id, end_user_id, external_id, mode, state, state_bytes)
        values (${conv}, ${t.ws}, ${t.botId}, ${t.connectionId}, ${t.endUserId}, ${conv}, ${mode}, ${JSON.stringify(emptyState())}::jsonb, 2)`);
      await tx.execute(sql`insert into inbound_events (id, workspace_id, connection_id, conversation_id, seq, kind, payload, idempotency_key)
        values (${event}, ${t.ws}, ${t.connectionId}, ${conv}, 1, 'message', ${JSON.stringify({ text: "سعر الكورس كام؟" })}::jsonb, ${event})`);
      const started = new Date(Date.now() - daysAgo * 86_400_000).toISOString();
      await tx.execute(sql`insert into turns (id, workspace_id, conversation_id, bot_id, trigger_event_id, status, started_at, ended_at)
        values (${newId("turn")}, ${t.ws}, ${conv}, ${t.botId}, ${event}, ${status}, ${started}, ${started})`);
    });
  }

  test("counts live turns and failures per day; emulator and eval traffic is not counted", async () => {
    const t = await agentWorkspace();
    await turn(t, "live", 1, "completed");
    await turn(t, "live", 1, "failed");
    await turn(t, "live", 3, "completed");
    await turn(t, "emulator", 1, "completed");
    await turn(t, "eval", 1, "failed");
    await turn(t, "live", 30, "completed"); // before the window

    const since = new Date(Date.now() - 14 * 86_400_000);
    const rows = await db.withWorkspace(t.ws, (tx) => agentActivity(tx, since));
    expect(rows.reduce((n, r) => n + r.messages, 0)).toBe(3);
    expect(rows.reduce((n, r) => n + r.errors, 0)).toBe(1);
    expect(rows.every((r) => r.botId === t.botId && /^\d{4}-\d{2}-\d{2}$/.test(r.day))).toBe(true);
  });

  test("another workspace sees none of an agent's activity", async () => {
    const t = await agentWorkspace();
    const other = await agentWorkspace();
    await turn(t, "live", 0, "completed");
    const since = new Date(Date.now() - 14 * 86_400_000);
    expect(await db.withWorkspace(other.ws, (tx) => agentActivity(tx, since))).toEqual([]);
  });
});
