import type { AgentSpec } from "@wakeel/contracts/browser";

/**
 * What one agent version changed against another (ADR-099 §1), as a short list a builder can read
 * before rolling back or restoring. Field by field, not a text diff of the JSON: "Instructions,
 * 12 lines added" says more than forty lines of braces.
 */

/** A field of the spec that is compared as one value. */
export type ScalarField = "name" | "summary" | "language" | "model" | "greeting" | "limits" | "appearance";
/** A field whose entries are compared by their name, so each one is added, removed or changed. */
export type ListField = "knowledge" | "tools" | "subagents" | "starters" | "tests";

export type SpecChange =
  | { field: ScalarField; kind: "changed" }
  | { field: "instructions"; kind: "changed"; added: number; removed: number }
  | { field: ListField; kind: "added" | "removed" | "changed"; item: string };

/** Compared before the instructions, and after them: the order the Build inspector shows them in. */
const BEFORE_INSTRUCTIONS: ScalarField[] = ["name", "summary", "language"];
const AFTER_INSTRUCTIONS: ScalarField[] = ["model", "greeting", "limits", "appearance"];

/** Every change from `before` to `after`, in the order the spec reads. */
export function specChanges(before: AgentSpec, after: AgentSpec): SpecChange[] {
  const changes: SpecChange[] = [];
  for (const field of BEFORE_INSTRUCTIONS)
    if (!same(before[field], after[field])) changes.push({ field, kind: "changed" });
  if (before.instructions !== after.instructions)
    changes.push({ field: "instructions", kind: "changed", ...lineCounts(before.instructions, after.instructions) });
  for (const field of AFTER_INSTRUCTIONS)
    if (!same(before[field], after[field])) changes.push({ field, kind: "changed" });
  changes.push(
    ...listChanges("knowledge", before.knowledge, after.knowledge, (k) => k.name),
    ...listChanges("tools", before.tools, after.tools, (t) => t.name),
    ...listChanges("subagents", before.subagents, after.subagents, (s) => s.name),
    ...listChanges("starters", before.starters, after.starters, (s) => s),
    ...listChanges("tests", before.tests, after.tests, (t) => t.input),
  );
  return changes;
}

/** Lines in one text and not the other, counted with repeats: what a reader would call added and removed. */
export function lineCounts(before: string, after: string): { added: number; removed: number } {
  const left = tally(before);
  const right = tally(after);
  let added = 0;
  let removed = 0;
  for (const [line, n] of right) added += Math.max(0, n - (left.get(line) ?? 0));
  for (const [line, n] of left) removed += Math.max(0, n - (right.get(line) ?? 0));
  return { added, removed };
}

function tally(text: string): Map<string, number> {
  const counts = new Map<string, number>();
  for (const line of text.split("\n")) {
    const key = line.trim();
    if (key) counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}

function listChanges<T>(field: ListField, before: T[], after: T[], key: (item: T) => string): SpecChange[] {
  const old = new Map(before.map((item) => [key(item), item]));
  const now = new Map(after.map((item) => [key(item), item]));
  const changes: SpecChange[] = [];
  for (const [item, value] of now) {
    const was = old.get(item);
    if (was === undefined) changes.push({ field, kind: "added", item });
    else if (!same(was, value)) changes.push({ field, kind: "changed", item });
  }
  for (const item of old.keys()) if (!now.has(item)) changes.push({ field, kind: "removed", item });
  return changes;
}

/** Structural equality for spec values: JSON with sorted keys, so key order never counts as a change. */
function same(a: unknown, b: unknown): boolean {
  return canonical(a) === canonical(b);
}

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value !== null && typeof value === "object")
    return `{${Object.keys(value)
      .sort()
      .filter((k) => (value as Record<string, unknown>)[k] !== undefined)
      .map((k) => `${JSON.stringify(k)}:${canonical((value as Record<string, unknown>)[k])}`)
      .join(",")}}`;
  return JSON.stringify(value) ?? "undefined";
}
