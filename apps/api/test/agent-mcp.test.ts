import { randomBytes } from "node:crypto";
import { fakeModel } from "@langchain/core/testing";
import type { McpHttpRequest, McpHttpResponse } from "@wakeel/agents";
import { AgentSpec, McpToolsResponse } from "@wakeel/contracts";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { type Browser, STUDIO, type Stack, signUp, startStack } from "./stack";

/**
 * ADR-109 §4: the Studio's "Load tools" for an MCP server. The API connects through egress (here a
 * fake that records what it was asked to send) with the inspector's address and headers, secrets
 * from the bot's draft values, and answers the server's tools ready to pin. Nothing is stored.
 */
let stack: Stack;
const TOKEN = "ihub-draft-0a1b2c3d4e5f";
const sent: { workspaceId: string; request: McpHttpRequest }[] = [];
let failWith: string | undefined;

async function fakeServer(workspaceId: string, request: McpHttpRequest): Promise<McpHttpResponse> {
  sent.push({ workspaceId, request });
  const rpc = JSON.parse(request.body) as { id?: number; method: string };
  const json = (body: unknown): McpHttpResponse => ({
    status: 200,
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: rpc.id, ...(body as object) }),
  });
  if (failWith) return json({ error: { code: -32001, message: failWith } });
  if (rpc.method === "initialize")
    return json({ result: { protocolVersion: "2025-06-18", serverInfo: { name: "insights-hub", version: "2.1.0" } } });
  if (rpc.method === "notifications/initialized") return { status: 202, headers: {}, body: "" };
  return json({
    result: {
      tools: [
        {
          name: "insights_read",
          description: "Reads one surface of the Insights Hub for a period.",
          inputSchema: {
            $schema: "http://json-schema.org/draft-07/schema#",
            type: "object",
            additionalProperties: false,
            properties: { surface: { type: "string" }, period: { type: "string", default: "this_month" } },
            required: ["surface"],
          },
        },
        { name: "insights_refresh_data", description: "يحدّث بيانات اللوحة.", inputSchema: { type: "object" } },
      ],
    },
  });
}

beforeAll(async () => {
  const noSearch = async () => {
    throw new Error("no embedding model in this test");
  };
  stack = await startStack({
    bridge: true,
    agents: {
      llm: { chatModel: async () => fakeModel() as never, embed: noSearch, rerank: noSearch },
      mcpEgress: (workspaceId) => (request) => fakeServer(workspaceId, request),
    },
  });
});

afterAll(async () => {
  await stack?.stop();
});

const slug = () => `s-${randomBytes(4).toString("hex")}`;

async function setup() {
  const owner = await signUp(stack.app);
  const ws = (await owner.send("POST", "/v1/workspaces", { name: "MCP", slug: slug() })).json().id as string;
  const created = await owner.send("POST", `/v1/workspaces/${ws}/agents`, {
    name: "مساعد",
    description: "مساعد موظفي الشركة يقرأ أرقام التسويق والمبيعات من لوحة المؤشرات",
  });
  expect(created.statusCode, created.body).toBe(201);
  const botId = created.json().botId as string;
  const agent = `/v1/workspaces/${ws}/bots/${botId}/agent`;
  return { owner, ws, botId, agent, tools: `${agent}/mcp/tools` };
}

async function setSecret(owner: Browser, ws: string, botId: string, agent: string) {
  // ADR-099 §2: a secret is declared by the spec that names it, so save a server that reads it first.
  const current = (await owner.get(agent)).json();
  const spec = AgentSpec.parse(current.spec);
  const res = await stack.app.inject({
    method: "PUT",
    url: agent,
    headers: { cookie: owner.cookie, origin: STUDIO, "x-csrf-token": owner.csrf, "if-match": `"${current.rev}"` },
    payload: {
      spec: {
        ...spec,
        tools: [
          {
            kind: "mcp",
            name: "insights",
            description: "Marketing and sales figures from the Insights Hub.",
            url: "https://insights.example.com/mcp",
            headers: { Authorization: { secret: "INSIGHTS_TOKEN" } },
            allow: ["insights_read"],
          },
        ],
      },
    },
  });
  expect(res.statusCode, res.body).toBe(200);
  const put = await owner.send("PUT", `/v1/workspaces/${ws}/bots/${botId}/config/draft/INSIGHTS_TOKEN`, {
    value: `Bearer ${TOKEN}`,
  });
  expect(put.statusCode, put.body).toBe(204);
}

const body = {
  url: "https://insights.example.com/mcp",
  headers: { Authorization: { secret: "INSIGHTS_TOKEN" }, "X-Client": "wakeelk" },
};

describe("Load tools (ADR-109 §4)", () => {
  test("lists the server's tools through egress, ready to pin, with the draft secret", async () => {
    const { owner, ws, botId, agent, tools } = await setup();
    await setSecret(owner, ws, botId, agent);
    sent.length = 0;
    const res = await owner.send("POST", tools, body);
    expect(res.statusCode, res.body).toBe(200);
    const parsed = McpToolsResponse.parse(res.json());
    expect(parsed.server).toEqual({ name: "insights-hub", version: "2.1.0" });
    expect(parsed.tools.map((t) => t.name)).toEqual(["insights_read", "insights_refresh_data"]);
    expect(parsed.tools[0]?.inputSchema).toEqual({
      type: "object",
      properties: { surface: { type: "string" }, period: { type: "string" } },
      required: ["surface"],
    });
    expect(parsed.tools[0]?.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(sent.map((s) => (JSON.parse(s.request.body) as { method: string }).method)).toEqual([
      "initialize",
      "notifications/initialized",
      "tools/list",
    ]);
    for (const s of sent) {
      expect(s.workspaceId).toBe(ws);
      expect(s.request.url).toBe(body.url);
      expect(s.request.headers).toMatchObject({ Authorization: `Bearer ${TOKEN}`, "X-Client": "wakeelk" });
    }
    expect(res.body).not.toContain(TOKEN);
  });

  test("a secret with no draft value is named, and nothing is sent", async () => {
    const { owner, tools } = await setup();
    sent.length = 0;
    const res = await owner.send("POST", tools, body);
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ code: "agent_secret_missing" });
    expect(sent).toHaveLength(0);
  });

  test("a server failure is a problem with the host and the reason, never the secret", async () => {
    const { owner, ws, botId, agent, tools } = await setup();
    await setSecret(owner, ws, botId, agent);
    failWith = `token ${TOKEN} is not allowed`;
    try {
      const res = await owner.send("POST", tools, body);
      expect(res.statusCode).toBe(502);
      expect(res.json()).toMatchObject({ code: "agent_mcp_failed" });
      expect(res.json().title).toContain("insights.example.com");
      expect(res.body).not.toContain(TOKEN);
    } finally {
      failWith = undefined;
    }
  });

  test("refuses an address that is not https and a person outside the workspace", async () => {
    const { owner, tools } = await setup();
    expect((await owner.send("POST", tools, { url: "http://10.0.0.5/mcp" })).statusCode).toBe(400);
    const stranger = await signUp(stack.app);
    expect((await stranger.send("POST", tools, { url: body.url })).statusCode).toBeGreaterThanOrEqual(403);
  });
});
