/** One server-sent event frame: `event: <type>` and `data: <json>` (bridge-api.openapi.yaml, sendMessage 200). */
export function sseFrame(type: string, data: unknown): string {
  // JSON has no raw line breaks, so one `data:` line carries it whole.
  return `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`;
}

/**
 * Headers for a server-sent event stream (ADR-091). `no-transform` and `x-accel-buffering: no` tell
 * any proxy or CDN on the way not to compress or hold back the stream: buffered, deltas arrive in
 * bursts however evenly they are written.
 */
export const SSE_HEADERS = {
  "content-type": "text/event-stream; charset=utf-8",
  "cache-control": "no-store, no-transform",
  "x-accel-buffering": "no",
  connection: "keep-alive",
} as const;
