import { AppError, Problem } from "@wakeel/contracts";
import { z } from "zod";
import type { EgressRequest } from "./ports";

/**
 * An agent's HTTP tool call through the egress service (ADR-020): the only way the worker reaches a
 * builder-supplied address. Egress resolves DNS, blocks private ranges, limits the body and
 * rate-limits per workspace; redirects are not followed, so a request with credentials never lands
 * on an address the builder did not write.
 */
const FetchResult = z.object({
  status: z.int().min(100).max(599),
  headers: z.array(z.tuple([z.string(), z.string()])),
  body: z.string(),
});

export function agentEgress(options: { egressUrl: string; egressToken: string; fetch?: typeof fetch }) {
  const endpoint = new URL("/v1/fetch", options.egressUrl);
  const send = options.fetch ?? fetch;
  return async (request: EgressRequest) => {
    let res: Response;
    try {
      res = await send(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${options.egressToken}` },
        body: JSON.stringify({
          workspaceId: request.workspaceId,
          url: request.url,
          method: request.method,
          headers: request.headers,
          ...(request.body === undefined ? {} : { body: request.body }),
          redirect: "manual",
          timeoutMs: request.timeoutMs,
        }),
        signal: AbortSignal.any([request.signal, AbortSignal.timeout(request.timeoutMs + 2_000)]),
      });
    } catch (cause) {
      throw new AppError(
        "source_fetch_failed",
        { url: request.url, message: "the egress service could not be reached" },
        { cause },
      );
    }
    const payload: unknown = await res.json().catch(() => undefined);
    if (res.status !== 200) {
      const problem = Problem.safeParse(payload);
      throw new AppError("source_fetch_failed", {
        url: request.url,
        message: problem.success ? problem.data.title : `egress answered ${res.status}`,
      });
    }
    const r = FetchResult.parse(payload);
    return {
      status: r.status,
      headers: Object.fromEntries(r.headers.map(([k, v]) => [k.toLowerCase(), v])),
      body: Uint8Array.from(Buffer.from(r.body, "base64")),
    };
  };
}
