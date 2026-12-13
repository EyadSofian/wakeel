import { randomBytes } from "node:crypto";
import { fakeModel } from "@langchain/core/testing";
import { AgentSpec } from "@wakeel/contracts";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { type Browser, STUDIO, type Stack, signUp, startStack } from "./stack";

/**
 * ADR-099 §2: an agent's secrets are the names its tools read (`SecretRef`). They are declared by
 * the spec, not by a workflow manifest; each is secret, so values are write-only and need
 * `secret.write`, exactly as ADR-037 says for workflow bots.
 */
let stack: Stack;
const CANARY = "canary-agent-secret-9d1e";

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

const slug = () => `s-${randomBytes(4).toString("hex")}`;

const crmTool = {
  kind: "http",
  name: "create_lead",
  description: "Registers an interested customer in the CRM.",
  method: "POST",
  url: "https://crm.example.com/api/leads",
  headers: { Authorization: { secret: "CRM_TOKEN" } },
  approval: "always",
};

async function saveSpec(owner: Browser, url: string, change: (spec: AgentSpec) => unknown) {
  const current = (await owner.get(url)).json();
  const res = await stack.app.inject({
    method: "PUT",
    url,
    headers: { cookie: owner.cookie, origin: STUDIO, "x-csrf-token": owner.csrf, "if-match": `"${current.rev}"` },
    payload: { spec: change(AgentSpec.parse(current.spec)) },
  });
  expect(res.statusCode, res.body).toBe(200);
}

/** An agent whose CRM tool reads CRM_TOKEN, and a builder in the same workspace. */
async function setup() {
  const owner = await signUp(stack.app);
  const ws = (await owner.send("POST", "/v1/workspaces", { name: "Secrets", slug: slug() })).json().id as string;
  const created = await owner.send("POST", `/v1/workspaces/${ws}/agents`, {
    name: "مساعد المبيعات",
    description: "بوت يرد على عملاء أكاديمية هندسية ويسجل المهتمين في نظام العملاء",
  });
  expect(created.statusCode, created.body).toBe(201);
  const botId = created.json().botId as string;
  const agent = `/v1/workspaces/${ws}/bots/${botId}/agent`;
  await saveSpec(owner, agent, (s) => ({ ...s, tools: [...s.tools, crmTool] }));
  const builder = await signUp(stack.app);
  const inv = await owner.send("POST", `/v1/workspaces/${ws}/invitations`, { email: builder.email, role: "builder" });
  const token = new URL(inv.json().acceptUrl).pathname.split("/").pop();
  expect((await builder.send("POST", "/v1/invitations/accept", { token })).statusCode).toBe(200);
  return { owner, builder, ws, agent, config: `/v1/workspaces/${ws}/bots/${botId}/config` };
}

describe("agent secrets (ADR-099 §2)", () => {
  test("lists the secrets the spec names, and never returns a value once set", async () => {
    const { owner, config } = await setup();
    const listed = await owner.get(config);
    expect(listed.statusCode, listed.body).toBe(200);
    expect(listed.json().data).toEqual([
      {
        key: "CRM_TOKEN",
        secret: true,
        description: null,
        declared: true,
        draft: { set: false, value: null, updatedAt: null },
        production: { set: false, value: null, updatedAt: null },
      },
    ]);

    expect((await owner.send("PUT", `${config}/production/CRM_TOKEN`, { value: CANARY })).statusCode).toBe(204);
    const after = await owner.get(config);
    expect(after.body).not.toContain(CANARY);
    expect(after.json().data[0]).toMatchObject({ production: { set: true, value: null }, draft: { set: false } });
  });

  test("a name the spec does not use cannot be set", async () => {
    const { owner, config } = await setup();
    const res = await owner.send("PUT", `${config}/draft/OTHER_TOKEN`, { value: "x" });
    expect(res.statusCode).toBe(400);
    expect(res.json().errors).toEqual([expect.objectContaining({ path: "key", code: "not_declared" })]);
  });

  test("a builder cannot write an agent secret; an owner can", async () => {
    const { owner, builder, config } = await setup();
    expect((await builder.send("PUT", `${config}/draft/CRM_TOKEN`, { value: CANARY })).statusCode).toBe(403);
    expect((await owner.send("PUT", `${config}/draft/CRM_TOKEN`, { value: CANARY })).statusCode).toBe(204);
  });

  test("a value whose tool was removed stays listed as no longer used, and can be deleted", async () => {
    const { owner, agent, config } = await setup();
    expect((await owner.send("PUT", `${config}/draft/CRM_TOKEN`, { value: CANARY })).statusCode).toBe(204);
    await saveSpec(owner, agent, (s) => ({ ...s, tools: s.tools.filter((t) => t.name !== "create_lead") }));
    expect((await owner.get(config)).json().data).toEqual([
      expect.objectContaining({
        key: "CRM_TOKEN",
        secret: true,
        declared: false,
        draft: expect.objectContaining({ set: true }),
      }),
    ]);
    expect((await owner.send("DELETE", `${config}/draft/CRM_TOKEN`)).statusCode).toBe(204);
    expect((await owner.get(config)).json().data).toEqual([]);
  });

  test("the audit log records the key, never the value", async () => {
    const { owner, ws, config } = await setup();
    await owner.send("PUT", `${config}/production/CRM_TOKEN`, { value: CANARY });
    const log = await owner.get(`/v1/workspaces/${ws}/audit-log?limit=5`);
    expect(log.body).not.toContain(CANARY);
    expect(log.json().data[0]).toMatchObject({
      action: "config_var.set",
      meta: { key: "CRM_TOKEN", env: "production", secret: true },
    });
  });

  test("another workspace's member cannot list or set the agent's secrets", async () => {
    const { config } = await setup();
    const stranger = await signUp(stack.app);
    expect((await stranger.get(config)).statusCode).toBe(404);
    expect((await stranger.send("PUT", `${config}/draft/CRM_TOKEN`, { value: CANARY })).statusCode).toBe(404);
  });
});
