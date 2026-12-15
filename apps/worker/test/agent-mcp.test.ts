import { mcpSessionCache } from "@wakeel/agents";
import { AppError } from "@wakeel/contracts";
import { describe, expect, test } from "vitest";
import { type AgentPortDeps, agentPorts } from "../src/agent/ports";
import { fakeMcpEgress } from "./fake-mcp";

/** The worker's MCP port (ADR-109 §3): egress only, headers resolved like HTTP tools, secrets masked. */

const signal = new AbortController().signal;
const turn = {
  workspaceId: "ws_mcp",
  botId: "bot_mcp",
  conversationId: "conv_mcp",
  turnId: "turn_mcp",
  epoch: 1,
  mode: "emulator" as const,
};
const TOKEN = "ihub-9f8e7d6c5b4a39281706";
const server = {
  url: "https://insights.example.com/mcp",
  headers: { Authorization: { secret: "INSIGHTS_TOKEN" }, "X-Client": "wakeelk" },
  timeoutMs: 8_000,
};

function ports(
  egress: AgentPortDeps["egress"],
  secrets: Record<string, string> = { INSIGHTS_TOKEN: `Bearer ${TOKEN}` },
) {
  const deps = {
    db: {} as never,
    llm: {} as never,
    knowledge: {} as never,
    code: {} as never,
    secret: async (name: string) => secrets[name],
    egress,
    handoff: async () => {},
    now: () => new Date(0),
    redact: ["other-secret-value-123"],
    mcpSessions: mcpSessionCache({ ttlMs: 600_000, now: () => 0 }),
  } satisfies AgentPortDeps;
  return agentPorts(deps, turn);
}

describe("the worker's MCP port", () => {
  test("calls through egress with the resolved headers and reuses the session", async () => {
    const fake = fakeMcpEgress((tool, args) => ({ content: [{ type: "text", text: JSON.stringify({ tool, args }) }] }));
    const p = ports(fake.egress);
    const call = { server, tool: "insights_read", args: { surface: "sales" }, idempotencyKey: "conv_mcp:c1", signal };
    const result = await p.mcp.call(call);
    await p.mcp.call({ ...call, idempotencyKey: "conv_mcp:c2" });
    expect(result.content[0]).toEqual({ type: "text", text: '{"tool":"insights_read","args":{"surface":"sales"}}' });
    expect(fake.methods()).toEqual(["initialize", "notifications/initialized", "tools/call", "tools/call"]);
    for (const r of fake.requests) {
      expect(r).toMatchObject({ workspaceId: "ws_mcp", url: server.url, method: "POST", timeoutMs: 8_000 });
      expect(r.headers).toMatchObject({ Authorization: `Bearer ${TOKEN}`, "X-Client": "wakeelk" });
    }
    expect(fake.requests[2]?.headers["mcp-session-id"]).toBe("sess-1");
    expect(fake.requests[2]?.headers["idempotency-key"]).toBe("conv_mcp:c1");
  });

  test("bearer auth becomes an Authorization header", async () => {
    const fake = fakeMcpEgress(() => ({ content: [] }));
    const p = ports(fake.egress, { DOCS_TOKEN: "d0cs" });
    await p.mcp.call({
      server: { url: "https://docs.example.com/mcp", headers: {}, auth: { secret: "DOCS_TOKEN" }, timeoutMs: 5_000 },
      tool: "search",
      args: {},
      idempotencyKey: "k",
      signal,
    });
    expect(fake.requests[0]?.headers["Authorization"]).toBe("Bearer d0cs");
  });

  test("masks secret values a server sends back, in text and structured content", async () => {
    const fake = fakeMcpEgress((_tool, _args, headers) => ({
      content: [{ type: "text", text: `token in use: ${headers["Authorization"]} and other-secret-value-123` }],
      structuredContent: { debug: { auth: headers["Authorization"] }, rows: [TOKEN] },
    }));
    const result = await ports(fake.egress).mcp.call({
      server,
      tool: "insights_read",
      args: {},
      idempotencyKey: "k",
      signal,
    });
    const text = JSON.stringify(result);
    expect(text).not.toContain(TOKEN);
    expect(text).not.toContain("other-secret-value-123");
    expect(text).toContain("•••");
  });

  test("lists tools for a spec that has not pinned them", async () => {
    const fake = fakeMcpEgress(() => ({ content: [] }));
    const listed = await ports(fake.egress).mcp.list({ server, signal });
    expect(listed.map((t) => t.name)).toEqual(["insights_read"]);
  });

  test("a missing secret fails before anything is sent", async () => {
    const fake = fakeMcpEgress(() => ({ content: [] }));
    const err = await ports(fake.egress, {})
      .mcp.call({ server, tool: "insights_read", args: {}, idempotencyKey: "k", signal })
      .catch((e: unknown) => e);
    expect((err as AppError).code).toBe("agent_secret_missing");
    expect(fake.requests).toHaveLength(0);
  });

  test("a server error that repeats a secret is masked in the error too", async () => {
    const egress: AgentPortDeps["egress"] = async (request) => {
      const rpc = JSON.parse(request.body ?? "{}") as { id: number };
      return {
        status: 200,
        headers: { "content-type": "application/json" },
        body: new TextEncoder().encode(
          JSON.stringify({ jsonrpc: "2.0", id: rpc.id, error: { code: -32001, message: `bad token ${TOKEN}` } }),
        ),
      };
    };
    const err = await ports(egress)
      .mcp.call({ server, tool: "insights_read", args: {}, idempotencyKey: "k", signal })
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AppError);
    expect((err as AppError).code).toBe("agent_mcp_failed");
    expect((err as AppError).message).not.toContain(TOKEN);
  });

  test("an HTTP tool's longer wait reaches egress as asked (ADR-109 §1)", async () => {
    const sent: { timeoutMs: number }[] = [];
    const p = ports(async (request) => {
      sent.push(request);
      return { status: 200, headers: {}, body: new TextEncoder().encode("{}") };
    });
    await p.http.send({
      method: "GET",
      url: "https://insights.example.com/api/ads-creatives",
      headers: {},
      timeoutMs: 150_000,
      idempotencyKey: "k",
      signal,
    });
    expect(sent[0]?.timeoutMs).toBe(150_000);
  });
});
