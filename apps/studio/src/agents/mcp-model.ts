import type { McpPinnedTool } from "@wakeel/contracts/browser";

/**
 * The MCP inspector's model (ADR-109 §4): one row per server tool, and the two edits ticking makes.
 * The spec's `allow` says what the agent may call; `pinned` holds what the model reads about each.
 */

export interface McpSelection {
  allow: string[];
  pinned: McpPinnedTool[];
}

/**
 * - `pinned`: allowed, and the server lists it as pinned (or the server is not loaded yet);
 * - `changed`: allowed, but the server now describes it differently;
 * - `unpinned`: allowed without a pin (a spec from before pinning);
 * - `available`: listed by the server, not allowed;
 * - `removed`: allowed, but the server no longer lists it.
 */
export type McpRowState = "pinned" | "changed" | "unpinned" | "available" | "removed";

export interface McpRow {
  name: string;
  title?: string;
  description: string;
  state: McpRowState;
  checked: boolean;
  /** The server's current version, when it is loaded and lists the tool. */
  listed?: McpPinnedTool;
}

export function mcpRows(tool: McpSelection, listed?: readonly McpPinnedTool[]): McpRow[] {
  const pins = new Map(tool.pinned.map((p) => [p.name, p]));
  const allowed = new Set(tool.allow);
  const wordsOf = (p: McpPinnedTool | undefined) => ({
    description: p?.description ?? "",
    ...(p?.title ? { title: p.title } : {}),
  });
  if (!listed)
    return tool.allow.map((name) => ({
      name,
      ...wordsOf(pins.get(name)),
      state: pins.has(name) ? "pinned" : "unpinned",
      checked: true,
    }));
  const rows: McpRow[] = listed.map((l) => {
    const pin = pins.get(l.name);
    const checked = allowed.has(l.name);
    const state: McpRowState = !checked ? "available" : !pin ? "unpinned" : pin.hash !== l.hash ? "changed" : "pinned";
    return { name: l.name, ...wordsOf(l), state, checked, listed: l };
  });
  const seen = new Set(listed.map((l) => l.name));
  for (const name of tool.allow)
    if (!seen.has(name)) rows.push({ name, ...wordsOf(pins.get(name)), state: "removed", checked: true });
  return rows;
}

/** Allows a server tool and pins this version of it, replacing an older pin. */
export function pinMcpTool(tool: McpSelection, version: McpPinnedTool): McpSelection {
  return {
    allow: tool.allow.includes(version.name) ? tool.allow : [...tool.allow, version.name],
    pinned: [...tool.pinned.filter((p) => p.name !== version.name), version],
  };
}

/** Stops the agent calling a server tool. */
export function unpinMcpTool(tool: McpSelection, name: string): McpSelection {
  return { allow: tool.allow.filter((n) => n !== name), pinned: tool.pinned.filter((p) => p.name !== name) };
}
