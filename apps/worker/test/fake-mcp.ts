import type { EgressRequest } from "../src/agent/ports";

/**
 * A fake remote MCP server behind a fake egress (ADR-109): it speaks Streamable HTTP with a
 * session, answers `tools/call` with whatever `answer` returns, and records every request egress
 * was asked to send, so a test can check the address, the headers and that nothing listed tools.
 */
export function fakeMcpEgress(answer: (tool: string, args: unknown, headers: Record<string, string>) => unknown) {
  const requests: (EgressRequest & { rpc: { method: string; params?: unknown } })[] = [];
  let sessions = 0;
  const egress = async (request: EgressRequest) => {
    const rpc = JSON.parse(request.body ?? "{}") as { id?: number; method: string; params?: Record<string, unknown> };
    requests.push({ ...request, rpc });
    const json = (result: unknown, headers: Record<string, string> = {}) => ({
      status: 200,
      headers: { "content-type": "application/json", ...headers },
      body: new TextEncoder().encode(JSON.stringify({ jsonrpc: "2.0", id: rpc.id, result })),
    });
    if (rpc.method === "initialize")
      return json(
        { protocolVersion: "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "insights", version: "2" } },
        { "mcp-session-id": `sess-${++sessions}` },
      );
    if (rpc.method === "notifications/initialized") return { status: 202, headers: {}, body: new Uint8Array() };
    if (rpc.method === "tools/list")
      return json({
        tools: [{ name: "insights_read", description: "Reads a surface.", inputSchema: { type: "object" } }],
      });
    if (rpc.method === "tools/call") {
      const p = rpc.params as { name: string; arguments: unknown };
      return json(answer(p.name, p.arguments, request.headers));
    }
    return { status: 400, headers: {}, body: new Uint8Array() };
  };
  return { egress, requests, methods: () => requests.map((r) => r.rpc.method) };
}
