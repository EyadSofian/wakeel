import { z } from "zod";
import { AgentSpec } from "./agent-spec";

/**
 * Agent export and import (ADR-099 §3). An export is the draft spec in a small envelope. Knowledge
 * bases and tables belong to the bot they were made in, so an import drops the knowledge entries
 * and table tools that point at them and says which; everything else arrives as it was.
 */

export const AgentExport = z.object({
  format: z.literal("wakeel.agent"),
  formatVersion: z.literal(1),
  exportedAt: z.iso.datetime({ offset: true }),
  spec: AgentSpec,
});
export type AgentExport = z.infer<typeof AgentExport>;

/** Something an import leaves out, named the way the builder named it. */
export interface DroppedReference {
  kind: "knowledge" | "table";
  name: string;
}

/** The spec a new agent gets from an export, and what had to be left out. */
export function importableAgentSpec(spec: AgentSpec): { spec: AgentSpec; dropped: DroppedReference[] } {
  const tables = spec.tools.filter((t) => t.kind === "table").map((t) => t.name);
  const knowledge = spec.knowledge.map((k) => k.name);
  const dropped: DroppedReference[] = [
    ...knowledge.map((name) => ({ kind: "knowledge" as const, name })),
    ...tables.map((name) => ({ kind: "table" as const, name })),
  ];
  if (dropped.length === 0) return { spec, dropped };
  const gone = new Set(tables);
  return {
    spec: AgentSpec.parse({
      ...spec,
      knowledge: [],
      tools: spec.tools.filter((t) => !gone.has(t.name)),
      subagents: spec.subagents.map((s) => ({ ...s, tools: s.tools.filter((t) => !gone.has(t)), knowledge: [] })),
    }),
    dropped,
  };
}
