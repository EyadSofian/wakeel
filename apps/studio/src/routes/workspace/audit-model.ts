import type { MessageKey } from "../../i18n";

/**
 * The Audit log's kinds of change (ADR-099 §5), each a set of action prefixes the API filters on.
 * Grouped the way people think about them, not the way actions are named.
 */
export const AUDIT_FILTERS = [
  { id: "all", label: "audit.filter.all", prefixes: [] },
  { id: "agents", label: "audit.filter.agents", prefixes: ["bot.", "workflow."] },
  { id: "people", label: "audit.filter.people", prefixes: ["member.", "invitation."] },
  { id: "keys", label: "audit.filter.keys", prefixes: ["api_key."] },
  { id: "secrets", label: "audit.filter.secrets", prefixes: ["config_var.", "secret."] },
  { id: "connections", label: "audit.filter.connections", prefixes: ["connection."] },
  { id: "workspace", label: "audit.filter.workspace", prefixes: ["workspace.", "agency."] },
] as const satisfies readonly { id: string; label: MessageKey; prefixes: readonly string[] }[];

export type AuditFilter = (typeof AUDIT_FILTERS)[number]["id"];

/** The audit-log query string for a filter, a person and a page. */
export function auditParams(filter: AuditFilter, actor: string | undefined, cursor: string | undefined): string {
  const params = new URLSearchParams({ limit: "50" });
  const prefixes = AUDIT_FILTERS.find((f) => f.id === filter)?.prefixes ?? [];
  if (prefixes.length > 0) params.set("action", prefixes.join(","));
  if (actor) params.set("actor", actor);
  if (cursor) params.set("cursor", cursor);
  return params.toString();
}

/** The kind of change an action is, by the same prefixes the filters use; what no filter names is the workspace's. */
export function auditKind(action: string): Exclude<AuditFilter, "all"> {
  const kind = AUDIT_FILTERS.find((f) => f.prefixes.some((p) => action.startsWith(p)))?.id;
  return kind === undefined || kind === "all" ? "workspace" : kind;
}

/** Entries by the day they happened on in the reader's own time, in the order they came. */
export function byDay<E extends { at: string | Date }>(entries: readonly E[]): { day: Date; entries: E[] }[] {
  const days: { day: Date; entries: E[] }[] = [];
  for (const entry of entries) {
    const at = new Date(entry.at);
    const last = days.at(-1);
    if (last && last.day.toDateString() === at.toDateString()) last.entries.push(entry);
    else days.push({ day: at, entries: [entry] });
  }
  return days;
}

/** How many days ago a day was in the reader's own time: 0 today, 1 yesterday. */
export function daysAgo(day: Date, now: Date): number {
  const start = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  return Math.round((start(now) - start(day)) / 86_400_000);
}
