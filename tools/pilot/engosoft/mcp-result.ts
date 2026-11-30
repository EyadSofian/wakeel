import { sandboxSource } from "./sandbox-source";

/**
 * Reads one MCP `tools/call` result for the Engosoft agent's code tools.
 *
 * Why: since 30 Nov the workspace MCP (Qodo `withMcpMedia`) appends media to a read: a second text
 * block `{"media":[…]}`, up to three inline base64 images and `resource_link` items. The tools
 * joined every text block and parsed the join, which is not JSON once media is present, so the
 * model got one long string (and `insightsRank` failed on the ads board). Now the data is the first
 * text block, media is one `media` list beside it, and image bytes never reach the model: it shows
 * a picture by its URL.
 *
 * The function runs in the sandbox, so it uses nothing from outside its own body.
 */
export const readMcpResult = (result: unknown): unknown => {
  const r = (result && typeof result === "object" ? result : {}) as {
    content?: unknown;
    isError?: boolean;
  };
  type Part = { type?: unknown; text?: unknown; uri?: unknown; name?: unknown; description?: unknown };
  const content = Array.isArray(r.content) ? (r.content as Part[]) : [];
  const texts = content
    .filter((c) => c && c.type === "text" && typeof c.text === "string")
    .map((c) => c.text as string);
  if (r.isError) throw new Error(`The tool reported an error: ${texts.join("\n").slice(0, 2000)}`);
  const parse = (s: string): unknown => {
    try {
      return JSON.parse(s);
    } catch {
      return undefined;
    }
  };
  const first = texts[0] ?? "";
  const data = parse(first);
  const media: { url?: unknown; [key: string]: unknown }[] = [];
  const seen = new Set<string>();
  const add = (m: { url?: unknown; [key: string]: unknown }) => {
    const url = typeof m.url === "string" ? m.url : "";
    if (!url || seen.has(url)) return;
    seen.add(url);
    media.push(m);
  };
  for (const s of texts.slice(1)) {
    const extra = parse(s) as { media?: unknown } | undefined;
    if (extra && Array.isArray(extra.media))
      for (const m of extra.media) if (m && typeof m === "object") add(m as { url?: unknown; [key: string]: unknown });
  }
  for (const c of content) {
    if (c && c.type === "resource_link" && typeof c.uri === "string") {
      const kind = typeof c.description === "string" ? c.description.split(":")[0]?.trim() : "";
      add({ kind: kind || "link", url: c.uri, ...(typeof c.name === "string" ? { name: c.name } : {}) });
    }
  }
  if (data === undefined) return media.length ? { text: first, media } : first;
  if (!media.length) return data;
  return data && typeof data === "object" && !Array.isArray(data) ? { ...(data as object), media } : { data, media };
};

/** The same function as sandbox source, for a code tool's body. */
export const MCP_RESULT_SOURCE = sandboxSource("readMcpResult", readMcpResult);

/**
 * `call(name, args)` for an Insights Hub code tool: one MCP tools/call with the user's own words as
 * user_message, asked once more when the connection fails (a cold month range can pass egress's
 * 10 s the first time), and read with readMcpResult. Needs MCP_RESULT_SOURCE before it.
 */
export const MCP_CALL_SOURCE = String.raw`const said = typeof event === "object" && event && typeof event.text === "string" && event.text.trim() ? event.text : "(no user message: called by the bot)";
async function call(name, args) {
  const body = JSON.stringify({ jsonrpc: "2.0", id: ctx.idempotencyKey, method: "tools/call", params: { name, arguments: { ...args, user_message: said } } });
  let res;
  for (let attempt = 1; ; attempt++) {
    try {
      res = await fetch(env.QODO_MCP_URL, { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream", authorization: "Bearer " + env.QODO_MCP_TOKEN }, body });
      break;
    } catch (error) {
      if (attempt >= 2) throw new Error("Insights Hub did not answer twice: " + (error && error.message ? error.message : error) + ". Say the data could not be read right now; do not guess figures.");
    }
  }
  if (!res.ok) throw new Error("Insights Hub answered HTTP " + res.status + ". Do not guess figures.");
  const out = await res.json();
  if (out.error) throw new Error("Insights Hub refused the call: " + (out.error.message || "unknown error") + ". Do not guess figures.");
  const read = readMcpResult(out.result);
  if (!read || typeof read !== "object") throw new Error("Insights Hub answered without data: " + String(read).slice(0, 300));
  return read;
}`;
