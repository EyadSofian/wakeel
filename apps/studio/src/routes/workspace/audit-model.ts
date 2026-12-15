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
