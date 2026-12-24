import { type DownloadPort, DownloadTooLarge, type HttpPort, type HttpRequest, type HttpResponse } from "./types";

/**
 * An `HttpPort` that goes through `apps/egress` (ADR-020): the platform never calls a provider or a
 * tenant URL from a service that holds secrets without that service's address policy.
 */
export interface EgressOptions {
  egressUrl: string;
  egressToken: string;
  workspaceId: string;
  fetchImpl?: typeof fetch;
}

export function egressHttp(options: EgressOptions): HttpPort {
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

/** The most one file may weigh: WhatsApp's own limit for sound and video (ADR-133 §1). */
export const MAX_DOWNLOAD_BYTES = 16 * 1024 * 1024;

/** A `DownloadPort` through `apps/egress`: redirects are followed there, where every hop is checked. */
export function egressDownload(options: EgressOptions): DownloadPort {
  const doFetch = options.fetchImpl ?? fetch;
  return async (request) => {
    const response = await doFetch(`${options.egressUrl.replace(/\/+$/, "")}/v1/fetch`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${options.egressToken}` },
      body: JSON.stringify({
        workspaceId: options.workspaceId,
        url: request.url,
        method: "GET",
        ...(request.headers ? { headers: request.headers } : {}),
        redirect: "follow",
        timeoutMs: 60_000,
        maxResponseBytes: MAX_DOWNLOAD_BYTES,
      }),
    });
    if (response.status !== 200) {
      const detail = await response.text().catch(() => "");
      // Egress's own words for a body past `maxResponseBytes` (apps/egress/src/fetch.ts, readBody).
      if (detail.includes("the response is larger than")) throw new DownloadTooLarge();
      throw new EgressRefusal(response.status, detail);
    }
    const body = (await response.json()) as { status: number; headers: [string, string][]; body: string };
    const type = body.headers.find(([k]) => k.toLowerCase() === "content-type")?.[1] ?? null;
    return { status: body.status, mimeType: type, bytes: new Uint8Array(Buffer.from(body.body, "base64")) };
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
