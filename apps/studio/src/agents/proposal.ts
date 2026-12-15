import type { AgentSpec, AgentSpecInput } from "@wakeel/contracts/browser";

/**
 * The Architect's proposal as a list a person can accept part by part (owner, 2026-12-11: "Proposed
 * changes to your agent", each with Add). The Architect returns a whole spec; this compares it with
 * the spec before the request, and builds the spec for the parts the person keeps.
 */

export type ChangeKind = "added" | "changed" | "removed";
export type ChangePart = "subagent" | "tool" | "knowledge" | "instructions" | "settings";

export interface ProposedChange {
  /** `subagent:<name>`, `tool:<name>`, `knowledge:<name>`, `instructions` or `settings`. */
  id: string;
  part: ChangePart;
  change: ChangeKind;
  /**
   * The part's own name for specialists, tools and knowledge (written by the builder or the model).
   * Empty for `instructions` and `settings`: the panel names those in the builder's language.
   */
  title: string;
  /** The part's description, or the start of the new instructions; empty for `settings`. */
  detail: string;
  /** For `settings`: which settings changed, in the order the panel lists them. */
  fields?: SettingKey[];
}

type Named = { name: string; description: string };
const LISTS = [
  ["subagent", "subagents"],
  ["tool", "tools"],
  ["knowledge", "knowledge"],
] as const;

/** The settings a proposal can change, beside the parts and the instructions, in display order. */
export const SETTINGS = [
  "name",
  "summary",
  "appearance",
  "language",
  "greeting",
  "model",
  "limits",
  "starters",
] as const satisfies readonly (keyof AgentSpec)[];
export type SettingKey = (typeof SETTINGS)[number];

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

function diffList(part: ChangePart, from: readonly Named[], to: readonly Named[]): ProposedChange[] {
  const old = new Map(from.map((x) => [x.name, x]));
  const now = new Map(to.map((x) => [x.name, x]));
  const out: ProposedChange[] = [];
  for (const x of to) {
    const was = old.get(x.name);
    if (!was) out.push({ id: `${part}:${x.name}`, part, change: "added", title: x.name, detail: x.description });
    else if (!same(was, x))
      out.push({ id: `${part}:${x.name}`, part, change: "changed", title: x.name, detail: x.description });
  }
  for (const x of from)
    if (!now.has(x.name))
      out.push({ id: `${part}:${x.name}`, part, change: "removed", title: x.name, detail: x.description });
  return out;
}

/** What the proposal changes: specialists, tools, knowledge, then the instructions, then other settings. */
export function proposedChanges(before: AgentSpec, after: AgentSpec): ProposedChange[] {
  const out: ProposedChange[] = [];
  for (const [part, key] of LISTS) out.push(...diffList(part, before[key], after[key]));
  if (before.instructions !== after.instructions)
    out.push({
      id: "instructions",
      part: "instructions",
      change: "changed",
      title: "",
      detail: after.instructions.replace(/\s+/g, " ").slice(0, 140),
    });
  const fields = SETTINGS.filter((k) => !same(before[k], after[k]));
  if (fields.length > 0)
    out.push({ id: "settings", part: "settings", change: "changed", title: "", detail: "", fields });
  return out;
}

function mergeList<T extends { name: string }>(part: ChangePart, from: T[], to: T[], keep: ReadonlySet<string>): T[] {
  const old = new Map(from.map((x) => [x.name, x]));
  const now = new Set(to.map((x) => x.name));
  const out: T[] = [];
  for (const x of to) {
    const was = old.get(x.name);
    if (keep.has(`${part}:${x.name}`) || (was && same(was, x))) out.push(x);
    else if (was) out.push(was);
  }
  // A removal the person declined: the part stays.
  for (const x of from) if (!now.has(x.name) && !keep.has(`${part}:${x.name}`)) out.push(x);
  return out;
}

/** The spec with only the accepted changes; specialists drop references to parts left out. */
export function mergeProposal(before: AgentSpec, after: AgentSpec, accepted: ReadonlySet<string>): AgentSpecInput {
  const tools = mergeList("tool", before.tools, after.tools, accepted);
  const knowledge = mergeList("knowledge", before.knowledge, after.knowledge, accepted);
  const toolNames = new Set(tools.map((t) => t.name));
  const kbNames = new Set(knowledge.map((k) => k.name));
  const subagents = mergeList("subagent", before.subagents, after.subagents, accepted).map((s) => ({
    ...s,
    tools: s.tools.filter((n) => toolNames.has(n)),
    knowledge: s.knowledge.filter((n) => kbNames.has(n)),
  }));
  const settings = accepted.has("settings")
    ? Object.fromEntries(SETTINGS.map((k) => [k, after[k]]))
    : Object.fromEntries(SETTINGS.map((k) => [k, before[k]]));
  return {
    ...before,
    ...settings,
    instructions: accepted.has("instructions") ? after.instructions : before.instructions,
    tools,
    knowledge,
    subagents,
  };
}
