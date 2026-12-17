import type { McpHttpRequest, McpHttpResponse, McpSend } from "@wakeel/agents";
import { AppError, Problem } from "@wakeel/contracts";
import { z } from "zod";

/**
 * The Studio's "Load tools" reaches an MCP server only through egress (ADR-109 §4, CLAUDE.md §9):
 * `POST /v1/fetch` with the workspace whose rate limit it counts against. Redirects are not
 * followed, so headers with credentials never land on an address the builder did not write.
 */
export type McpEgress = (workspaceId: string) => McpSend;

const FetchResult = z.object({
  status: z.int().min(100).max(599),
  headers: z.array(z.tuple([z.string(), z.string()])),
  body: z.string(),
});

export type StudioEgress = (
  workspaceId: string,
  request: Omit<McpHttpRequest, "body"> & {
    method: "POST" | "GET";
    body?: string;
  },
) => Promise<McpHttpResponse>;

export function studioThroughEgress(options: { egressUrl: string; egressToken: string }): StudioEgress {
  const endpoint = new URL("/v1/fetch", options.egressUrl);
  return async (workspaceId, request) => {
    const host = new URL(request.url).host;
    let res: Response;
    try {
      res = await fetch(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${options.egressToken}` },
        body: JSON.stringify({
          workspaceId,
          url: request.url,
          method: request.method,
          headers: request.headers,
          body: request.body,
          redirect: "manual",
          timeoutMs: request.timeoutMs,
        }),
        signal: AbortSignal.any([request.signal, AbortSignal.timeout(request.timeoutMs + 2_000)]),
      });
    } catch (cause) {
      throw new AppError("agent_mcp_failed", { host, message: "the egress service could not be reached" }, { cause });
    }
    const payload: unknown = await res.json().catch(() => undefined);
    if (res.status !== 200) {
      const problem = Problem.safeParse(payload);
      throw new AppError("agent_mcp_failed", {
        host,
        message: problem.success ? problem.data.title : `egress answered ${res.status}`,
      });
    }
    const r = FetchResult.parse(payload);
    return {
      status: r.status,
      headers: Object.fromEntries(r.headers.map(([k, v]) => [k.toLowerCase(), v])),
      body: Buffer.from(r.body, "base64").toString("utf8"),
    };
  };
}

export function mcpThroughEgress(options: { egressUrl: string; egressToken: string }): McpEgress {
  const send = studioThroughEgress(options);
  return (workspaceId) => (request) => send(workspaceId, { ...request, method: "POST" });
}
