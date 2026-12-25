import type { AuditActorType, AuditMeta } from "@wakeel/contracts";
import { type AuditEntry, appendAudit, type Tx } from "@wakeel/db";

/**
 * The audit log writer (task 1.6, threat T12). Every mutation of a workspace writes one entry in
 * the same transaction as the change, so there is never a change without its entry or an entry for
 * a change that rolled back. Actions are a closed list: a new mutation needs a new action here.
 *
 * `meta` says what changed in small JSON values. Never put secrets, keys, tokens or message
 * content in it.
 */
export const AUDIT_ACTIONS = [
  "workspace.created",
  "workspace.updated",
  "member.joined",
  "member.role_changed",
  "member.access_changed",
  "member.removed",
  "invitation.created",
  "invitation.revoked",
  "api_key.created",
  "api_key.revoked",
  "secret.written",
  "secret.deleted",
  "bot.created",
  "bot.updated",
  "bot.deleted",
  "workflow.created",
  "workflow.deleted",
  // Task 5.2 (ADR-028 §8): written by the delivery worker as the system actor.
  "connection.disabled",
  // Task 5.5 (ADR-030): the Studio's Connections screens.
  "connection.created",
  "connection.updated",
  "connection.secret_rotated",
  // Task 7.1 (ADR-036): versions.
  "bot.published",
  "bot.rolled_back",
  "bot.restored",
  // Task 7.6 (ADR-038).
  "bot.imported",
  // Task 7.3 (ADR-037): config variable values; meta never holds the value.
  "config_var.set",
  "config_var.deleted",
  "file.created",
  "file.uploaded",
  "agency.created",
  // ADR-090: archive an agent, bring it back, and the worker's purge after the restore window.
  "bot.archived",
  "bot.unarchived",
  "bot.purged",
  // ADR-112 to 114: the native inbox. Meta never holds message text.
  "channel.created",
  "channel.updated",
  "channel.deleted",
  "channel.setup_revealed",
  "channel.templates_synced",
  // ADR-124: the web chat widget saved (meta: how many popups), and its identity secret replaced.
  "channel.widget_updated",
  "channel.identity_secret_rotated",
  "contact.created",
  "contact.updated",
  "thread.assigned",
  "thread.resolved",
  "thread.ai_resumed",
  "message.retried",
  // ADR-115: CRM. Meta holds ids and stage names, never notes, values of custom fields or contact text.
  "pipeline.created",
  "pipeline.updated",
  "pipeline.archived",
  "deal.created",
  "deal.updated",
  "deal.stage_changed",
  "deal.won",
  "deal.lost",
  "deal.reopened",
  "deal.assigned",
  "task.created",
  "task.updated",
  "task.completed",
  "task.cancelled",
  "task.reassigned",
  "crm_setting.changed",
  // ADR-139: tickets. Meta holds ids, the status and the priority, never the subject or the solution.
  "ticket.created",
  "ticket.updated",
  "ticket.assigned",
  "ticket.solved",
  "ticket.reopened",
  // ADR-116: cards a workspace made. Meta holds the card id, name and version, never its definition.
  "card.created",
  "card.updated",
  "card.deleted",
  // ADR-120: integration connections. Meta holds the provider and name, never a credential.
  "integration.connected",
  "integration.renamed",
  "integration.credentials_replaced",
  "integration.disconnected",
] as const;
export type AuditActionName = (typeof AUDIT_ACTIONS)[number];

export interface AuditActor {
  type: AuditActorType;
  /** User or API key id; absent for `system`. */
  id?: string;
  ip?: string;
}

export interface AuditEvent {
  action: AuditActionName;
  target?: { type: string; id: string };
  meta?: AuditMeta;
}

/** Writes one entry for `event` by `actor` in the transaction's workspace. */
export async function audit(tx: Tx, actor: AuditActor, event: AuditEvent): Promise<AuditEntry> {
  return appendAudit(tx, {
    actorType: actor.type,
    ...(actor.id === undefined ? {} : { actorId: actor.id }),
    ...(actor.ip === undefined ? {} : { ip: actor.ip }),
    action: event.action,
    ...(event.target === undefined ? {} : { targetType: event.target.type, targetId: event.target.id }),
    ...(event.meta === undefined ? {} : { meta: event.meta }),
  });
}
