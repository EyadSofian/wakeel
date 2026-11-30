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
