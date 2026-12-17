import { AgentCardId, AppError, SaveCardRequest } from "@wakeel/contracts";
import { createCard, deleteCard, getCard, listCards, updateCard } from "@wakeel/db";
import { audit } from "@wakeel/telemetry";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { pathParams } from "../params";
import { etag, expectedRevision } from "../revision";
import { auditActor, requireMember, type StudioDeps } from "../studio";

const CardP = z.object({ cardId: AgentCardId });

/**
 * The cards a workspace made (ADR-116). Everyone who can read agents sees the published ones (the
 * library offers them); builders see and edit drafts too. Saving never runs anything: a card is a
 * template for a tool, and the tool's own kind decides how it executes.
 */
export async function cardRoutes(app: FastifyInstance, deps: StudioDeps): Promise<void> {
  const root = "/v1/workspaces/:workspaceId/cards";
  const db = deps.db;

  app.get(root, async (request, reply) => {
    const m = await requireMember(deps, request, reply, "bot.read");
    const canEdit = m.membership.role !== "viewer";
    const data = await db.withWorkspace(m.workspaceId, (tx) => listCards(tx, { publishedOnly: !canEdit }));
    return { data, nextCursor: null };
  });

  app.post(root, async (request, reply) => {
    const m = await requireMember(deps, request, reply, "bot.create");
    const body = SaveCardRequest.parse(request.body);
    const card = await db.withWorkspace(m.workspaceId, async (tx) => {
      const c = await createCard(tx, { manifest: body.manifest, publish: body.publish, userId: m.session.user.id });
      await audit(tx, auditActor(m, request), {
        action: "card.created",
        target: { type: "card", id: c.id },
        meta: { name: c.manifest.name, version: c.version, status: c.status },
      });
      return c;
    });
    return reply.code(201).header("etag", etag(card.revision)).send(card);
  });

  app.get(`${root}/:cardId`, async (request, reply) => {
    const m = await requireMember(deps, request, reply, "bot.read");
    const { cardId } = pathParams(CardP, request);
    const card = await db.withWorkspace(m.workspaceId, (tx) => getCard(tx, cardId));
    if (card.status === "draft" && m.membership.role === "viewer") throw new AppError("not_found");
    return reply.header("etag", etag(card.revision)).send(card);
  });

  app.put(`${root}/:cardId`, async (request, reply) => {
    const m = await requireMember(deps, request, reply, "bot.create");
    const { cardId } = pathParams(CardP, request);
    const body = SaveCardRequest.parse(request.body);
    const revision = expectedRevision(request);
    const card = await db.withWorkspace(m.workspaceId, async (tx) => {
      const c = await updateCard(tx, cardId, { manifest: body.manifest, publish: body.publish }, revision);
      await audit(tx, auditActor(m, request), {
        action: "card.updated",
        target: { type: "card", id: c.id },
        meta: { name: c.manifest.name, version: c.version, status: c.status },
      });
      return c;
    });
    return reply.header("etag", etag(card.revision)).send(card);
  });

  app.delete(`${root}/:cardId`, async (request, reply) => {
    const m = await requireMember(deps, request, reply, "bot.delete");
    const { cardId } = pathParams(CardP, request);
    await db.withWorkspace(m.workspaceId, async (tx) => {
      await deleteCard(tx, cardId);
      await audit(tx, auditActor(m, request), { action: "card.deleted", target: { type: "card", id: cardId } });
    });
    return reply.code(204).send();
  });
}
