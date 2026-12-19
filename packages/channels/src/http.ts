import type { HttpPort, HttpRequest, HttpResponse } from "./types";

/**
 * An `HttpPort` that goes through `apps/egress` (ADR-020): the platform never calls a provider or a
 * tenant URL from a service that holds secrets without that service's address policy.
 */
export function egressHttp(options: {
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
        maxResponseBytes: 1_000_000,
      }),
    });
    if (response.status !== 200) {
      // Egress's own refusal or failure: the request did not reach the provider.
      throw new EgressRefusal(response.status, await response.text().catch(() => ""));
    }
    const body = (await response.json()) as { status: number; headers: [string, string][]; body: string };
    return {
      status: body.status,
      headers: Object.fromEntries(body.headers.map(([k, v]) => [k.toLowerCase(), v])),
      text: Buffer.from(body.body, "base64").toString("utf8"),
    };
  };
}

export class EgressRefusal extends Error {
  constructor(
    readonly status: number,
    readonly detail: string,
  ) {
    super(`Egress answered ${status}`);
    this.name = "EgressRefusal";
  }
}
