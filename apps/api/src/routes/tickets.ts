import { holds } from "@wakeel/auth";
import {
  AppError,
  AssignTicketRequest,
  CreateTicketRequest,
  type InboxEvent,
  SolveTicketRequest,
  type TicketDetail,
  TicketId,
  TicketListQuery,
  UpdateTicketRequest,
} from "@wakeel/contracts";
import type { Database, Tx } from "@wakeel/db";
import {
  assignTicket,
  createTicket,
  getTicket,
  listTickets,
  reopenTicket,
  solveTicket,
  ticketCounts,
  updateTicket,
} from "@wakeel/inbox/store";
import { type AuditActionName, audit } from "@wakeel/telemetry";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { pathParams } from "../params";
import { etag, expectedRevision } from "../revision";
import { auditActor, type MemberContext, requireMember, type StudioDeps } from "../studio";

export interface TicketRoutesDeps {
  studio: StudioDeps;
  db: Database;
  publish(workspaceId: string, event: InboxEvent): Promise<void>;
  now?: () => Date;
}

const TicketP = z.object({ ticketId: TicketId });

/** The last number seen, kept opaque so it can change. */
const cursorOf = (number: number) => Buffer.from(String(number)).toString("base64url");
const readCursor = (raw: string) => {
  const text = Buffer.from(raw, "base64url").toString("utf8");
  if (!/^[1-9]\d{0,8}$/.test(text))
    throw new AppError("validation_failed", {}, { detail: "Reload the list to reset its cursor." });
  return Number(text);
};

/**
 * Tickets (ADR-139). Signed-in members only. Whoever may assign conversations (`inbox.assign`) sees
 * and moves everyone's; others see their own and the ones nobody has. The audit log gets ids, the
 * status and the priority, never what a person or the agent wrote.
 */
export async function ticketRoutes(app: FastifyInstance, deps: TicketRoutesDeps): Promise<void> {
  const root = "/v1/workspaces/:workspaceId/tickets";
  const { db } = deps;
  const now = () => (deps.now ?? (() => new Date()))();
  const viewerOf = (m: MemberContext) => ({
    membershipId: m.membership.id,
    seeAll: holds(m.membership, "inbox.assign"),
  });
  const send = (reply: FastifyReply, ticket: TicketDetail) => reply.header("etag", etag(ticket.revision)).send(ticket);

  /** The inbox shows the ticket and may have changed with it, so an open page reads both again. */
  const announce = async (m: MemberContext, ticket: TicketDetail) => {
    if (ticket.threadId)
      await deps
        .publish(m.workspaceId, { type: "thread.updated", threadId: ticket.threadId })
        .catch((err: unknown) => app.log.warn({ err }, "ticket change was not announced"));
  };

  const change = async (
    request: FastifyRequest,
    m: MemberContext,
    action: AuditActionName,
    run: (tx: Tx) => Promise<TicketDetail>,
  ) => {
    const ticket = await db.withWorkspace(m.workspaceId, async (tx) => {
      const next = await run(tx);
      await audit(tx, auditActor(m, request), {
        action,
        target: { type: "ticket", id: next.id },
        meta: { status: next.status, priority: next.priority, assignee: next.assigneeMembershipId },
      });
      return next;
    });
    await announce(m, ticket);
    return ticket;
  };

  app.get(root, async (request, reply) => {
    const m = await requireMember(deps.studio, request, reply, "ticket.read");
    const q = TicketListQuery.parse(request.query);
    const rows = await db.withWorkspace(m.workspaceId, (tx) =>
      listTickets(tx, q, viewerOf(m), q.cursor ? readCursor(q.cursor) : undefined),
    );
    const data = rows.slice(0, q.limit);
    const last = data.at(-1);
    return { data, nextCursor: last && rows.length > q.limit ? cursorOf(last.number) : null };
  });

  app.get(`${root}/counts`, async (request, reply) => {
    const m = await requireMember(deps.studio, request, reply, "ticket.read");
    return db.withWorkspace(m.workspaceId, (tx) => ticketCounts(tx, viewerOf(m)));
  });

  app.post(root, async (request, reply) => {
    const m = await requireMember(deps.studio, request, reply, "ticket.write");
    const body = CreateTicketRequest.parse(request.body);
    const ticket = await change(request, m, "ticket.created", (tx) => createTicket(tx, body, viewerOf(m)));
    return send(reply.code(201), ticket);
  });

  app.get(`${root}/:ticketId`, async (request, reply) => {
    const m = await requireMember(deps.studio, request, reply, "ticket.read");
    const { ticketId } = pathParams(TicketP, request);
    return send(reply, await db.withWorkspace(m.workspaceId, (tx) => getTicket(tx, ticketId, viewerOf(m))));
  });

  app.patch(`${root}/:ticketId`, async (request, reply) => {
    const m = await requireMember(deps.studio, request, reply, "ticket.write");
    const { ticketId } = pathParams(TicketP, request);
    const body = UpdateTicketRequest.parse(request.body);
    const revision = expectedRevision(request);
    return send(
      reply,
      await change(request, m, "ticket.updated", (tx) => updateTicket(tx, ticketId, body, revision, viewerOf(m))),
    );
  });

  app.post(`${root}/:ticketId/assign`, async (request, reply) => {
    const m = await requireMember(deps.studio, request, reply, "ticket.write");
    const { ticketId } = pathParams(TicketP, request);
    const { membershipId } = AssignTicketRequest.parse(request.body);
    return send(
      reply,
      await change(request, m, "ticket.assigned", (tx) => assignTicket(tx, ticketId, membershipId, viewerOf(m))),
    );
  });

  app.post(`${root}/:ticketId/solve`, async (request, reply) => {
    const m = await requireMember(deps.studio, request, reply, "ticket.write");
    const { ticketId } = pathParams(TicketP, request);
    const { solution } = SolveTicketRequest.parse(request.body ?? {});
    return send(
      reply,
      await change(request, m, "ticket.solved", (tx) => solveTicket(tx, ticketId, solution, viewerOf(m), now())),
    );
  });

  app.post(`${root}/:ticketId/reopen`, async (request, reply) => {
    const m = await requireMember(deps.studio, request, reply, "ticket.write");
    const { ticketId } = pathParams(TicketP, request);
    return send(reply, await change(request, m, "ticket.reopened", (tx) => reopenTicket(tx, ticketId, viewerOf(m))));
  });
}
