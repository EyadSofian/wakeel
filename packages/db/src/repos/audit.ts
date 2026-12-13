import { AuditAction, AuditActorType, AuditMeta, newId } from "@wakeel/contracts";
import { and, desc, eq, lt, or, sql } from "drizzle-orm";
import type { Tx } from "../client";
import { auditLog } from "../schema/platform";
import { currentWorkspace } from "./scope";

/** Storage for `audit_log`. The writer API with its rules lives in `packages/telemetry` (task 1.6). */

export interface AuditEntry {
  id: string;
  workspaceId: string;
  actorType: AuditActorType;
  actorId: string | null;
  action: string;
  targetType: string | null;
  targetId: string | null;
  meta: AuditMeta;
  ip: string | null;
  at: Date;
}

export interface AppendAuditInput {
  actorType: AuditActorType;
  /** Required unless `actorType` is `system`. */
  actorId?: string;
  action: string;
  targetType?: string;
  targetId?: string;
  meta?: AuditMeta;
  ip?: string;
  at?: Date;
}

const toEntry = (row: typeof auditLog.$inferSelect): AuditEntry => ({
  ...row,
  actorType: AuditActorType.parse(row.actorType),
  meta: AuditMeta.parse(row.meta),
});

export async function appendAudit(tx: Tx, input: AppendAuditInput): Promise<AuditEntry> {
  const [row] = await tx
    .insert(auditLog)
    .values({
      id: newId("aud", input.at === undefined ? {} : { now: input.at.getTime() }),
      workspaceId: currentWorkspace,
      actorType: AuditActorType.parse(input.actorType),
      actorId: input.actorId ?? null,
      action: AuditAction.parse(input.action),
      targetType: input.targetType ?? null,
      targetId: input.targetId ?? null,
      meta: AuditMeta.parse(input.meta ?? {}),
      ip: input.ip ?? null,
      ...(input.at === undefined ? {} : { at: input.at }),
    })
    .returning();
  if (!row) throw new Error("insert returned no row");
  return toEntry(row);
}

export interface AuditCursor {
  at: Date;
  id: string;
}

/** Newest first. Pass the last entry of a page as `before` to get the next page. */
export async function listAudit(
  tx: Tx,
  options: {
    limit: number;
    before?: AuditCursor;
    /** Keeps entries whose action starts with any of these (`bot.`, `member.`); ADR-099 §5. */
    actionPrefixes?: readonly string[];
    /** Keeps one actor's entries. */
    actorId?: string;
  },
): Promise<AuditEntry[]> {
  const { before, actionPrefixes, actorId } = options;
  const rows = await tx
    .select()
    .from(auditLog)
    .where(
      and(
        before === undefined
          ? undefined
          : or(lt(auditLog.at, before.at), and(eq(auditLog.at, before.at), lt(auditLog.id, before.id))),
        // starts_with, not LIKE: an underscore in `api_key.` is a character, not a wildcard.
        actionPrefixes?.length
          ? or(...actionPrefixes.map((prefix) => sql`starts_with(${auditLog.action}, ${prefix})`))
          : undefined,
        actorId === undefined ? undefined : eq(auditLog.actorId, actorId),
      ),
    )
    .orderBy(desc(auditLog.at), desc(auditLog.id))
    .limit(options.limit);
  return rows.map(toEntry);
}
