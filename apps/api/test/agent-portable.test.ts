import { randomBytes } from "node:crypto";
import { fakeModel } from "@langchain/core/testing";
import { AgentExport, AgentSpec, newElementId } from "@wakeel/contracts";
import { grantEntitlement } from "@wakeel/db";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { type Browser, STUDIO, type Stack, signUp, startStack } from "./stack";

/**
 * ADR-099 §3: an agent exports as its spec and imports as a new agent. Knowledge bases and tables
 * belong to the bot they were made in, so the import drops them and says which. Secret values never
 * travel: the spec names secrets, it does not hold them.
 */
let stack: Stack;
const CANARY = "canary-export-secret-51f0";

beforeAll(async () => {
  const noSearch = async () => {
    throw new Error("no embedding model in this test");
  };
  stack = await startStack({
    bridge: true,
    agents: { llm: { chatModel: async () => fakeModel() as never, embed: noSearch, rerank: noSearch } },
  });
});

afterAll(async () => {
  await stack?.stop();
});

const slug = () => `x-${randomBytes(4).toString("hex")}`;

async function workspace(owner: Browser) {
  return (await owner.send("POST", "/v1/workspaces", { name: "Portable", slug: slug() })).json().id as string;
}

/** An agent with a table tool and a CRM tool that reads CRM_TOKEN, whose value is set. */
async function agentWithTools(owner: Browser) {
  const ws = await workspace(owner);
  const created = await owner.send("POST", `/v1/workspaces/${ws}/agents`, {
    name: "مساعد المبيعات",
    description: "بوت يرد على عملاء أكاديمية هندسية ويسجل المهتمين في نظام العملاء",
  });
  const botId = created.json().botId as string;
  const bot = `/v1/workspaces/${ws}/bots/${botId}`;
  const table = await owner.send("POST", `${bot}/tables`, {
    name: "course_prices",
    columns: [{ id: newElementId("col"), name: "course", type: "string", required: true }],
  });
  expect(table.statusCode, table.body).toBe(201);
  const current = (await owner.get(`${bot}/agent`)).json();
  const spec = {
    ...AgentSpec.parse(current.spec),
    tools: [
      {
        kind: "table",
        name: "course_prices",
        description: "Prices of every course per country.",
        tableId: table.json().id,
        access: "read",
      },
      {
        kind: "http",
        name: "create_lead",
        description: "Registers an interested customer in the CRM.",
        method: "POST",
        url: "https://crm.example.com/api/leads",
        headers: { Authorization: { secret: "CRM_TOKEN" } },
        approval: "always",
      },
    ],
  };
  const saved = await stack.app.inject({
    method: "PUT",
    url: `${bot}/agent`,
    headers: { cookie: owner.cookie, origin: STUDIO, "x-csrf-token": owner.csrf, "if-match": `"${current.rev}"` },
    payload: { spec },
  });
  expect(saved.statusCode, saved.body).toBe(200);
  expect((await owner.send("PUT", `${bot}/config/production/CRM_TOKEN`, { value: CANARY })).statusCode).toBe(204);
  return { ws, botId, bot };
}

describe("agent export and import (ADR-099 §3)", () => {
  test("exports the draft spec as an attachment, without secret values", async () => {
    const owner = await signUp(stack.app);
    const a = await agentWithTools(owner);
    const res = await owner.get(`/v1/workspaces/${a.ws}/bots/${a.botId}/export`);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.headers["content-disposition"]).toMatch(/^attachment; filename=".+\.wakeel\.json"$/);
    expect(res.body).not.toContain(CANARY);
    const file = AgentExport.parse(res.json());
    expect(file.spec.tools.map((t) => t.name)).toEqual(["course_prices", "create_lead"]);
  });

  test("imports into another workspace as a new agent, dropping the table tool and saying so", async () => {
    const owner = await signUp(stack.app);
    const a = await agentWithTools(owner);
    const file = (await owner.get(`/v1/workspaces/${a.ws}/bots/${a.botId}/export`)).json();
    const other = await workspace(owner);
    const res = await owner.send("POST", `/v1/workspaces/${other}/bots/import`, {
      name: "نسخة المبيعات",
      slug: slug(),
      file,
    });
    expect(res.statusCode, res.body).toBe(201);
    expect(res.json()).toMatchObject({
      bot: { name: "نسخة المبيعات" },
      dropped: [{ kind: "table", name: "course_prices" }],
    });
    const imported = (await owner.get(`/v1/workspaces/${other}/bots/${res.json().bot.id}/agent`)).json();
    expect(imported.spec.name).toBe("نسخة المبيعات");
    expect(imported.spec.tools.map((t: { name: string }) => t.name)).toEqual(["create_lead"]);
    expect(imported.issues).toEqual([]);
    // The secret's name came along; its value did not.
    const config = (await owner.get(`/v1/workspaces/${other}/bots/${res.json().bot.id}/config`)).json();
    expect(config.data).toEqual([
      expect.objectContaining({ key: "CRM_TOKEN", production: expect.objectContaining({ set: false }) }),
    ]);
    const log = (await owner.get(`/v1/workspaces/${other}/audit-log?limit=1`)).json().data;
    expect(log[0]).toMatchObject({ action: "bot.imported", meta: { kind: "agent", dropped: 1 } });
  });

  test("a file that is neither an agent nor a bot export is refused with a field error", async () => {
    const owner = await signUp(stack.app);
    const ws = await workspace(owner);
    const res = await owner.send("POST", `/v1/workspaces/${ws}/bots/import`, {
      name: "x",
      slug: slug(),
      file: { format: "wakeel.agent", formatVersion: 2, spec: {} },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().errors).toEqual([expect.objectContaining({ path: "file", code: "not_a_bot_export" })]);
  });

  test("an imported agent whose model is above the plan is refused like a save", async () => {
    const owner = await signUp(stack.app);
    const a = await agentWithTools(owner);
    const file = (await owner.get(`/v1/workspaces/${a.ws}/bots/${a.botId}/export`)).json();
    const other = await workspace(owner);
    const userId = (await owner.get("/v1/auth/session")).json().user.id as string;
    await stack.db.withWorkspace(other, (tx) =>
      grantEntitlement(tx, { planKey: "starter", planVersion: 1, reason: "plan gate test", grantedBy: userId }),
    );
    const premium = { ...file, spec: { ...file.spec, model: { ...file.spec.model, id: "claude-opus-5-5" } } };
    const res = await owner.send("POST", `/v1/workspaces/${other}/bots/import`, {
      name: "x",
      slug: slug(),
      file: premium,
    });
    expect(res.statusCode, res.body).toBe(400);
    expect(res.json().errors).toEqual([expect.objectContaining({ code: "model_not_in_plan" })]);
  });

  test("another workspace's member cannot export the agent", async () => {
    const owner = await signUp(stack.app);
    const stranger = await signUp(stack.app);
    const a = await agentWithTools(owner);
    expect((await stranger.get(`/v1/workspaces/${a.ws}/bots/${a.botId}/export`)).statusCode).toBe(404);
  });
});
