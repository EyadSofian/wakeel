/**
 * The one way a connector reaches the network: a port the caller wires to `apps/egress` (CLAUDE.md
 * §9), so a connector never opens a socket itself and every address passes the egress policy. Tests
 * pass a fake that records what would leave.
 */
export interface HttpRequest {
  url: string;
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  headers?: Record<string, string>;
  body?: string;
  timeoutMs?: number;
}

export interface HttpResponse {
  status: number;
  headers: Record<string, string>;
  text: string;
}

export type HttpPort = (request: HttpRequest) => Promise<HttpResponse>;

/** Parses a JSON body, or undefined when the body is not JSON (an HTML error page, an empty reply). */
export function jsonOf(response: HttpResponse): unknown {
  try {
    return JSON.parse(response.text);
  } catch {
    return undefined;
  }
}

export const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
