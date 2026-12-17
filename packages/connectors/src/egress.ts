import type { HttpPort, HttpRequest, HttpResponse } from "./http";

/**
 * The `HttpPort` connectors use in production: every request goes through `apps/egress` (ADR-020,
 * CLAUDE.md §9), which applies the address policy (no private networks, no redirects followed)
 * before anything reaches Odoo.
 */
export function egressHttpPort(options: {
  egressUrl: string;
  egressToken: string;
  workspaceId: string;
  fetchImpl?: typeof fetch;
}): HttpPort {
  const doFetch = options.fetchImpl ?? fetch;
  return async (request: HttpRequest): Promise<HttpResponse> => {
    const response = await doFetch(`${options.egressUrl.replace(/\/+$/, "")}/v1/fetch`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${options.egressToken}` },
      body: JSON.stringify({
        workspaceId: options.workspaceId,
        url: request.url,
        method: request.method,
        ...(request.headers ? { headers: request.headers } : {}),
        ...(request.body !== undefined ? { body: request.body, bodyEncoding: "utf8" } : {}),
        redirect: "manual",
        timeoutMs: request.timeoutMs ?? 15_000,
        maxResponseBytes: 2_000_000,
      }),
    });
    if (response.status !== 200) throw new Error(`Egress refused the request (${response.status}).`);
    const body = (await response.json()) as { status: number; headers: [string, string][]; body: string };
    return {
      status: body.status,
      headers: Object.fromEntries(body.headers.map(([k, v]) => [k.toLowerCase(), v])),
      text: Buffer.from(body.body, "base64").toString("utf8"),
    };
  };
}
