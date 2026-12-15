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
  /** The builder's own wait for this tool, when it has one. */
  timeoutMs?: number;
}

export function mcpRows(tool: McpSelection, listed?: readonly McpPinnedTool[]): McpRow[] {
  const pins = new Map(tool.pinned.map((p) => [p.name, p]));
  const allowed = new Set(tool.allow);
  const waitOf = (name: string) => {
    const timeoutMs = pins.get(name)?.timeoutMs;
    return timeoutMs === undefined ? {} : { timeoutMs };
  };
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
      ...waitOf(name),
    }));
  const rows: McpRow[] = listed.map((l) => {
    const pin = pins.get(l.name);
    const checked = allowed.has(l.name);
    const state: McpRowState = !checked ? "available" : !pin ? "unpinned" : pin.hash !== l.hash ? "changed" : "pinned";
    return { name: l.name, ...wordsOf(l), state, checked, listed: l, ...waitOf(l.name) };
  });
  const seen = new Set(listed.map((l) => l.name));
  for (const name of tool.allow)
    if (!seen.has(name))
      rows.push({ name, ...wordsOf(pins.get(name)), state: "removed", checked: true, ...waitOf(name) });
  return rows;
}

/** Allows a server tool and pins this version of it, replacing an older pin but keeping its time limit. */
export function pinMcpTool(tool: McpSelection, version: McpPinnedTool): McpSelection {
  const old = tool.pinned.find((p) => p.name === version.name);
  const { timeoutMs: _listed, ...rest } = version;
  return {
    allow: tool.allow.includes(version.name) ? tool.allow : [...tool.allow, version.name],
    pinned: [
      ...tool.pinned.filter((p) => p.name !== version.name),
      old?.timeoutMs === undefined ? rest : { ...rest, timeoutMs: old.timeoutMs },
    ],
  };
}

/** How long one pinned tool may wait (ADR-109 §1); `undefined` means the server's own limit. */
export function setMcpTimeout(tool: McpSelection, name: string, timeoutMs: number | undefined): McpSelection {
  return {
    allow: tool.allow,
    pinned: tool.pinned.map((p) => {
      if (p.name !== name) return p;
      const { timeoutMs: _old, ...rest } = p;
      return timeoutMs === undefined ? rest : { ...rest, timeoutMs };
    }),
  };
}

/** Stops the agent calling a server tool. */
export function unpinMcpTool(tool: McpSelection, name: string): McpSelection {
  return { allow: tool.allow.filter((n) => n !== name), pinned: tool.pinned.filter((p) => p.name !== name) };
}
