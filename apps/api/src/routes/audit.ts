import { AppError, type AuditEntryResponse, ListQuery } from "@wakeel/contracts";
import { type AuditCursor, type AuditEntry, listAudit } from "@wakeel/db";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { requirePermission, type StudioDeps } from "../studio";

const Cursor = z.object({ at: z.iso.datetime(), id: z.string() });

/** ADR-099 §5: up to six action prefixes (`bot.,member.`) and one actor id. */
const AuditQuery = ListQuery.extend({
  action: z
    .string()
    .regex(/^[a-z_]+\.?(,[a-z_]+\.?){0,5}$/)
    .optional(),
  actor: z
    .string()
    .regex(/^[a-z]+_[0-9a-z]{1,40}$/)
    .optional(),
});

const encodeCursor = (e: AuditEntry) =>
  Buffer.from(JSON.stringify({ at: e.at.toISOString(), id: e.id })).toString("base64url");

function decodeCursor(cursor: string): AuditCursor {
  try {
    const parsed = Cursor.parse(JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")));
    return { at: new Date(parsed.at), id: parsed.id };
  } catch {
    throw new AppError(
      "validation_failed",
      {},
      { errors: [{ path: "cursor", code: "invalid_cursor", message: "Use the nextCursor from the previous page" }] },
    );
  }
}

const toResponse = (e: AuditEntry): AuditEntryResponse => ({
  id: e.id,
  at: e.at.toISOString(),
  actor: { type: e.actorType, id: e.actorId },
  action: e.action,
  target: e.targetType !== null && e.targetId !== null ? { type: e.targetType, id: e.targetId } : null,
  meta: e.meta,
  ip: e.ip,
});

/** `GET /v1/workspaces/{id}/audit-log` (task 1.6): newest first, cursor-paginated, filterable (ADR-099 §5). */
export async function auditRoutes(app: FastifyInstance, deps: StudioDeps): Promise<void> {
  app.get("/v1/workspaces/:workspaceId/audit-log", async (request, reply) => {
    const ctx = await requirePermission(deps, request, reply, "audit.read");
    const query = AuditQuery.parse(request.query);
    const before = query.cursor === undefined ? undefined : decodeCursor(query.cursor);
    // One extra row says whether there is a next page without a count query.
    const rows = await deps.db.withWorkspace(ctx.workspaceId, (tx) =>
      listAudit(tx, {
        limit: query.limit + 1,
        ...(before === undefined ? {} : { before }),
        ...(query.action === undefined ? {} : { actionPrefixes: query.action.split(",") }),
        ...(query.actor === undefined ? {} : { actorId: query.actor }),
      }),
    );
    const page = rows.slice(0, query.limit);
    const last = page[page.length - 1];
    return {
      data: page.map(toResponse),
      nextCursor: rows.length > query.limit && last !== undefined ? encodeCursor(last) : null,
    };
  });
}
