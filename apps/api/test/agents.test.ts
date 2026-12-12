import { randomBytes } from "node:crypto";
import { fakeModel } from "@langchain/core/testing";
import { AgentSpec, newId } from "@wakeel/contracts";
import { grantEntitlement, insertAgentEvents } from "@wakeel/db";
import { superuserQuery } from "@wakeel/db/testing";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { type Browser, type Stack, signUp, startStack } from "./stack";

/**
 * ADR-079: the Studio v2 agent routes, signed in, against real Postgres and Redis. The Architect
 * drafts with a fake model; nothing leaves the process.
 */
let stack: Stack;
const architect = fakeModel();

beforeAll(async () => {
  // No embedding model here: the Architect's knowledge excerpts fail quietly and it drafts without them.
  const noSearch = async () => {
    throw new Error("no embedding model in this test");
  };
  stack = await startStack({
    bridge: true,
    agents: { llm: { chatModel: async () => architect as never, embed: noSearch, rerank: noSearch } },
  });
});

afterAll(async () => {
  await stack?.stop();
});

beforeEach(() => {
  stack.autoWork.on = false;
  stack.jobs.length = 0;
});

const slug = () => `a-${randomBytes(4).toString("hex")}`;

async function workspace(owner: Browser) {
  const res = await owner.send("POST", "/v1/workspaces", { name: "Agents", slug: slug() });
  expect(res.statusCode, res.body).toBe(201);
  return res.json().id as string;
}

async function agentOf(owner: Browser) {
  const ws = await workspace(owner);
  const res = await owner.send("POST", `/v1/workspaces/${ws}/agents`, {
    name: "مساعد المبيعات",
    description: "بوت يرد على عملاء أكاديمية هندسية عن الكورسات والأسعار والمواعيد",
  });
  expect(res.statusCode, res.body).toBe(201);
  return { ws, botId: res.json().botId as string, base: `/v1/workspaces/${ws}/bots/${res.json().botId}/agent` };
}

describe("agents", () => {
  test("creates an agent from a description, lists it, and saves the draft against its revision", async () => {
    const owner = await signUp(stack.app);
    const a = await agentOf(owner);

    const list = (await owner.get(`/v1/workspaces/${a.ws}/agents`)).json();
    expect(list.data).toEqual([
      expect.objectContaining({
        botId: a.botId,
        name: "مساعد المبيعات",
        model: "gpt-6.1-terra",
        knowledge: 0,
        appearance: null,
      }),
    ]);

    const got = await owner.get(a.base);
    expect(got.statusCode, got.body).toBe(200);
    expect(got.headers.etag).toBe('"0"');
    const spec = AgentSpec.parse(got.json().spec);
    expect(spec.instructions).toContain("أكاديمية هندسية");
    expect(got.json().issues).toEqual([]);

    const changed = { ...spec, greeting: "أهلاً بيك", appearance: { icon: "graduation-cap", color: "logic" } };
    const missing = await owner.send("PUT", a.base, { spec: changed });
    expect(missing.statusCode).toBe(400);
    const saved = await stack.app.inject({
      method: "PUT",
      url: a.base,
      headers: {
        cookie: owner.cookie,
        origin: "https://studio.wakeel.test",
        "x-csrf-token": owner.csrf,
        "if-match": '"0"',
      },
      payload: { spec: changed },
    });
    expect(saved.statusCode, saved.body).toBe(200);
    expect(saved.headers.etag).toBe('"1"');
    // The chosen face is listed with the agent (ADR-083).
    expect((await owner.get(`/v1/workspaces/${a.ws}/agents`)).json().data[0].appearance).toEqual({
      icon: "graduation-cap",
      color: "logic",
    });
    const stale = await stack.app.inject({
      method: "PUT",
      url: a.base,
      headers: {
        cookie: owner.cookie,
        origin: "https://studio.wakeel.test",
        "x-csrf-token": owner.csrf,
        "if-match": '"0"',
      },
      payload: { spec: changed },
    });
    expect(stale.statusCode).toBe(409);
    expect(stale.json().code).toBe("revision_conflict");
    const invalid = await stack.app.inject({
      method: "PUT",
      url: a.base,
      headers: {
        cookie: owner.cookie,
        origin: "https://studio.wakeel.test",
        "x-csrf-token": owner.csrf,
        "if-match": '"1"',
      },
      payload: { spec: { ...changed, instructions: "x" } },
    });
    expect(invalid.statusCode).toBe(400);
  });

  test("an agent cannot be saved with a model above the workspace's plan (ADR-088 §3.3)", async () => {
    const owner = await signUp(stack.app);
    const a = await agentOf(owner);
    const userId = (await owner.get("/v1/auth/session")).json().user.id as string;
    await stack.db.withWorkspace(a.ws, (tx) =>
      grantEntitlement(tx, { planKey: "starter", planVersion: 1, reason: "plan gate test", grantedBy: userId }),
    );
    const spec = AgentSpec.parse((await owner.get(a.base)).json().spec);
    const save = (next: unknown, rev: string) =>
      stack.app.inject({
        method: "PUT",
        url: a.base,
        headers: {
          cookie: owner.cookie,
          origin: "https://studio.wakeel.test",
          "x-csrf-token": owner.csrf,
          "if-match": rev,
        },
        payload: { spec: next },
      });
    const premium = await save({ ...spec, model: { ...spec.model, id: "claude-opus-5-5" } }, '"0"');
    expect(premium.statusCode, premium.body).toBe(400);
    expect(premium.json()).toMatchObject({
      code: "validation_failed",
      errors: [{ path: "spec.model.id", code: "model_not_in_plan" }],
    });
    const standard = await save({ ...spec, model: { ...spec.model, id: "claude-haiku-5-5" } }, '"0"');
    expect(standard.statusCode, standard.body).toBe(200);
  });

  test("drafts the agent with the Architect and publishes it", async () => {
    const owner = await signUp(stack.app);
    const a = await agentOf(owner);
    architect.structuredResponse({
      name: "مساعد الكورسات",
      summary: "يرد على أسئلة الكورسات.",
      language: "auto",
      instructions: "أنت مساعد أكاديمية هندسية. لا تذكر سعرًا إلا من قاعدة المعرفة.",
      greeting: "أهلاً!",
      knowledge: [],
      subagents: [],
      handoff: true,
      starters: ["عندكم Revit؟"],
      tests: [{ input: "سعر Revit؟", expect: "Gives the price from knowledge or says it does not have it" }],
      notes: "Add your course catalogue as knowledge.",
    });
    const drafted = await stack.app.inject({
      method: "POST",
      url: `${a.base}/architect`,
      headers: {
        cookie: owner.cookie,
        origin: "https://studio.wakeel.test",
        "x-csrf-token": owner.csrf,
        "if-match": '"0"',
      },
      payload: { description: "عايز بوت يرد على العملاء عن الكورسات ويحولهم لموظف لو طلبوا" },
    });
    expect(drafted.statusCode, drafted.body).toBe(200);
    expect(drafted.json()).toMatchObject({
      rev: 1,
      notes: "Add your course catalogue as knowledge.",
      spec: { name: "مساعد الكورسات" },
    });
    expect(drafted.json().spec.tools).toEqual([expect.objectContaining({ kind: "handoff" })]);

    const published = await owner.send("POST", `${a.base}/publish`, { label: "First" });
    expect(published.statusCode, published.body).toBe(201);
    expect(published.json().number).toBe(1);
    expect((await owner.get(a.base)).json().publishedVersionId).toBe(published.json().id);

    // Creating and publishing are in the workspace's activity, newest first.
    const log = (await owner.get(`/v1/workspaces/${a.ws}/audit-log`)).json().data as { action: string }[];
    expect(log.slice(0, 2).map((e) => e.action)).toEqual(["bot.published", "bot.created"]);
  });

  test("reports each agent's live activity per day, zero when quiet", async () => {
    const owner = await signUp(stack.app);
    const a = await agentOf(owner);
    const res = await owner.get(`/v1/workspaces/${a.ws}/agents/activity`);
    expect(res.statusCode, res.body).toBe(200);
    const body = res.json() as { days: string[]; data: unknown[] };
    expect(body.days).toHaveLength(14);
    expect(body.days.at(-1)).toBe(new Date().toISOString().slice(0, 10));
    // Only the test chat has been used: no live traffic, so no agent has numbers yet.
    expect(body.data).toEqual([]);
    const stranger = await signUp(stack.app);
    expect((await stranger.get(`/v1/workspaces/${a.ws}/agents/activity`)).statusCode).toBe(404);
  });

  test("sends approvals from the test chat through the Bridge inbound path", async () => {
    const owner = await signUp(stack.app);
    const a = await agentOf(owner);
    const chat = `test-${randomBytes(3).toString("hex")}`;
    const sent = await owner.send(
      "POST",
      `/v1/workspaces/${a.ws}/bots/${a.botId}/emulator/conversations/${chat}/messages`,
      {
        userId: "builder",
        message: { type: "text", text: "سجلني" },
      },
    );
    expect(sent.statusCode, sent.body).toBe(202);
    const approval = await owner.send("POST", `${a.base}/test/${chat}/approval`, {
      decisions: [{ callId: "call_1", decision: "approve" }],
    });
    expect(approval.statusCode, approval.body).toBe(202);
    const rows = (await superuserQuery(
      stack.pg.urls,
      "select kind, payload->>'name' as name, payload->'payload' as body from inbound_events where conversation_id = $1 order by seq",
      [sent.json().conversationId],
    )) as { kind: string; name: string | null; body: unknown }[];
    expect(rows.map((r) => [r.kind, r.name])).toEqual([
      ["message", null],
      ["event", "agent.approval"],
    ]);
    expect(rows[1]?.body).toEqual({ decisions: [{ callId: "call_1", decision: "approve" }] });
  });

  test("lists runs and shows one run's events and transcript", async () => {
    const owner = await signUp(stack.app);
    const a = await agentOf(owner);
    const chat = `test-${randomBytes(3).toString("hex")}`;
    const sent = await owner.send(
      "POST",
      `/v1/workspaces/${a.ws}/bots/${a.botId}/emulator/conversations/${chat}/messages`,
      {
        userId: "builder",
        message: { type: "text", text: "عندكم كورسات إيه؟" },
      },
    );
    const conversationId = sent.json().conversationId as string;
    const turnId = newId("turn");
    const at = new Date().toISOString();
    await stack.db.withWorkspace(a.ws, (tx) =>
      insertAgentEvents(tx, {
        botId: a.botId,
        conversationId,
        turnId,
        fromSeq: 0,
        events: [
          { type: "run_started", at, turnId, conversationId, botId: a.botId },
          {
            type: "tool_finished",
            at,
            callId: "c1",
            agent: "main",
            tool: "search_courses",
            ms: 120,
            ok: true,
            output: "3 passages",
          },
          { type: "run_finished", at, ms: 1800, status: "completed", tokens: { input: 800, output: 60 } },
        ],
      }),
    );
    const runs = await owner.get(`${a.base}/runs`);
    expect(runs.statusCode, runs.body).toBe(200);
    expect(runs.json().data).toEqual([
      expect.objectContaining({ turnId, status: "completed", ms: 1800, toolCalls: 1, input: "عندكم كورسات إيه؟" }),
    ]);
    const one = await owner.get(`${a.base}/runs/${turnId}`);
    expect(one.statusCode, one.body).toBe(200);
    expect(one.json().events.map((e: { type: string }) => e.type)).toEqual([
      "run_started",
      "tool_finished",
      "run_finished",
    ]);
    expect(one.json().messages[0]).toMatchObject({ direction: "in", payload: { text: "عندكم كورسات إيه؟" } });
  });

  test("archives an agent, lists it as archived, restores it, and deletes it only once archived (ADR-090)", async () => {
    const owner = await signUp(stack.app);
    const a = await agentOf(owner);
    const bot = `/v1/workspaces/${a.ws}/bots/${a.botId}`;

    const live = await owner.send("DELETE", bot);
    expect(live.statusCode, live.body).toBe(409);
    expect(live.json().code).toBe("agent_not_archived");

    const archived = await owner.send("POST", `${bot}/archive`);
    expect(archived.statusCode, archived.body).toBe(200);
    const { archivedAt, purgeAt } = archived.json();
    expect(new Date(purgeAt).getTime() - new Date(archivedAt).getTime()).toBe(30 * 86_400_000);

    expect((await owner.get(`/v1/workspaces/${a.ws}/agents`)).json().data).toEqual([]);
    expect((await owner.get(a.base)).statusCode).toBe(404);
    const list = (await owner.get(`/v1/workspaces/${a.ws}/agents/archived`)).json();
    expect(list.data).toEqual([expect.objectContaining({ botId: a.botId, name: "مساعد المبيعات", purgeAt })]);
    expect((await owner.send("POST", `${bot}/archive`)).statusCode).toBe(404);

    const restored = await owner.send("POST", `${bot}/restore`);
    expect(restored.statusCode, restored.body).toBe(200);
    expect((await owner.get(a.base)).statusCode).toBe(200);
    expect((await owner.get(`/v1/workspaces/${a.ws}/agents/archived`)).json().data).toEqual([]);

    expect((await owner.send("POST", `${bot}/archive`)).statusCode).toBe(200);
    const deleted = await owner.send("DELETE", bot);
    expect(deleted.statusCode, deleted.body).toBe(204);
    expect((await owner.send("POST", `${bot}/restore`)).statusCode).toBe(404);

    const actions = (await superuserQuery(
      stack.pg.urls,
      "select action from audit_log where workspace_id = $1 and target_id = $2 order by at, id",
      [a.ws, a.botId],
    )) as { action: string }[];
    expect(actions.map((r) => r.action)).toEqual([
      "bot.created",
      "bot.archived",
      "bot.unarchived",
      "bot.archived",
      "bot.deleted",
    ]);
  });

  test("another workspace's member cannot archive, restore or delete the agent (ADR-090)", async () => {
    const owner = await signUp(stack.app);
    const stranger = await signUp(stack.app);
    const a = await agentOf(owner);
    const own = await workspace(stranger);
    const foreign = `/v1/workspaces/${own}/bots/${a.botId}`;
    expect((await stranger.send("POST", `${foreign}/archive`)).statusCode).toBe(404);
    expect((await stranger.send("POST", `/v1/workspaces/${a.ws}/bots/${a.botId}/archive`)).statusCode).toBe(404);
    await owner.send("POST", `/v1/workspaces/${a.ws}/bots/${a.botId}/archive`);
    expect((await stranger.send("POST", `${foreign}/restore`)).statusCode).toBe(404);
    expect((await stranger.send("DELETE", foreign)).statusCode).toBe(404);
    expect((await stranger.get(`/v1/workspaces/${own}/agents/archived`)).json().data).toEqual([]);
    expect((await owner.get(`/v1/workspaces/${a.ws}/agents/archived`)).json().data).toHaveLength(1);
  });

  test("another workspace's member cannot read, change, test or publish the agent", async () => {
    const owner = await signUp(stack.app);
    const stranger = await signUp(stack.app);
    const a = await agentOf(owner);
    // Not a member: the workspace is not revealed (404), as on every other workspace route.
    const refused = [404];
    expect(refused).toContain((await stranger.get(a.base)).statusCode);
    expect(refused).toContain((await stranger.send("POST", `${a.base}/publish`, { label: "x" })).statusCode);
    expect(refused).toContain((await stranger.get(`${a.base}/runs`)).statusCode);
    expect(refused).toContain(
      (await stranger.send("POST", `${a.base}/test/x/approval`, { decisions: [{ callId: "c", decision: "approve" }] }))
        .statusCode,
    );
    const own = await workspace(stranger);
    expect((await stranger.get(`/v1/workspaces/${own}/bots/${a.botId}/agent`)).statusCode).toBe(404);
  });
});
