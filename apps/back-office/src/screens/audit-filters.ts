import { WorkspaceId } from "@wakeel/contracts/browser";

/** What the audit screen's filter controls hold, as typed. */
export interface AuditFilters {
  actor: string;
  action: string;
  workspace: string;
  /** `YYYY-MM-DD`, a UTC day. */
  from: string;
  to: string;
}

export const EMPTY_AUDIT_FILTERS: AuditFilters = { actor: "", action: "", workspace: "", from: "", to: "" };

export const hasAuditFilters = (f: AuditFilters): boolean => Object.values(f).some((v) => v.trim() !== "");

/** True for a workspace id that is typed but not (yet) a valid id: the box says so instead of sending it. */
export const workspaceIdProblem = (typed: string): boolean =>
  typed.trim() !== "" && !WorkspaceId.safeParse(typed.trim()).success;

/** A UTC day as the instant it starts, or undefined when the text is not a real date. */
function dayStart(day: string): Date | undefined {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return undefined;
  const at = new Date(`${day}T00:00:00.000Z`);
  return Number.isNaN(at.getTime()) || at.toISOString().slice(0, 10) !== day ? undefined : at;
}

/**
 * The query the api takes, from what is typed. A value that is not valid yet is left out rather
 * than sent: the api would refuse it, and a half-typed id should not flash an error per keystroke.
 * Dates are whole UTC days, so "to" is the start of the day after it (the api's `to` is exclusive).
 */
export function auditQuery(f: AuditFilters): {
  actorUserId?: string;
  action?: string;
  targetWorkspaceId?: string;
  from?: string;
  to?: string;
} {
  const out: ReturnType<typeof auditQuery> = {};
  if (f.actor !== "") out.actorUserId = f.actor;
  if (f.action !== "") out.action = f.action;
  const workspace = f.workspace.trim();
  if (workspace !== "" && WorkspaceId.safeParse(workspace).success) out.targetWorkspaceId = workspace;
  const from = dayStart(f.from);
  if (from !== undefined) out.from = from.toISOString();
  const to = dayStart(f.to);
  if (to !== undefined) out.to = new Date(to.getTime() + 86_400_000).toISOString();
  return out;
}
