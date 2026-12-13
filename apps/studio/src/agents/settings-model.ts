import { AgentExport, type DroppedReference, importableAgentSpec } from "@wakeel/contracts/browser";

/**
 * Reading an export file before import (ADR-099 §3): the same parse and the same drop rule the API
 * applies, so the preview names exactly what the new agent will not have.
 */
export type AgentFile = { ok: true; file: AgentExport; dropped: DroppedReference[] } | { ok: false };

/** At most this many bytes are read; an export is a few kilobytes, a spec at most a few hundred. */
export const MAX_IMPORT_BYTES = 2_000_000;

export function readAgentFile(text: string): AgentFile {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { ok: false };
  }
  const parsed = AgentExport.safeParse(json);
  if (!parsed.success) return { ok: false };
  return { ok: true, file: parsed.data, dropped: importableAgentSpec(parsed.data.spec).dropped };
}

/** A file name for the download: the agent's address-safe name, then the export suffix. */
export function exportFileName(slug: string): string {
  return `${slug || "agent"}.wakeel.json`;
}
