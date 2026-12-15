import {
  AgentExport,
  AppError,
  BotExport,
  BotName,
  type BotResponse,
  BotSlug,
  externalReferences,
  importableAgentSpec,
  regenerateIds,
} from "@wakeel/contracts";
import {
  assembleDraft,
  assertWithinPlan,
  type Bot,
  createAgent,
  createBotFromDefinition,
  findAgentDraft,
  getBot,
} from "@wakeel/db";
import { audit } from "@wakeel/telemetry";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { BotParams, pathParams } from "../params";
import { type ActorContext, auditActor, requirePermission, type StudioDeps } from "../studio";
import { assertSpecInPlan } from "./agents";

const userOf = (ctx: ActorContext) => (ctx.type === "user" ? ctx.session.user.id : null);

const toBot = (b: Bot): BotResponse => ({
  id: b.id,
  name: b.name,
  slug: b.slug,
  defaultLocale: b.defaultLocale,
  publishedVersionId: b.publishedVersionId,
  createdAt: b.createdAt.toISOString(),
  updatedAt: b.updatedAt.toISOString(),
});

const ImportRequest = z.strictObject({ name: BotName, slug: BotSlug, file: z.unknown() });

/**
 * Bot export and import (task 7.6, ADR-038). An agent (ADR-079) exports its draft spec and imports
 * as a new agent without the knowledge bases and tables of the bot it came from (ADR-099 §3).
 */
export async function portableRoutes(app: FastifyInstance, deps: StudioDeps): Promise<void> {
  const base = "/v1/workspaces/:workspaceId/bots";

  app.get(`${base}/:botId/export`, async (request, reply) => {
    const ctx = await requirePermission(deps, request, reply, "bot.read");
    const { botId } = pathParams(BotParams, request);
    const { bot, file } = await deps.db.withWorkspace(ctx.workspaceId, async (tx) => {
      const bot = await getBot(tx, botId);
      const agent = await findAgentDraft(tx, botId);
      const exportedAt = deps.now().toISOString();
      const file: AgentExport | BotExport = agent
        ? { format: "wakeel.agent", formatVersion: 1, exportedAt, spec: agent.spec }
        : { format: "wakeel.bot", formatVersion: 1, exportedAt, definition: await assembleDraft(tx, botId) };
      return { bot, file };
    });
    return reply
      .header("content-disposition", `attachment; filename="${bot.slug}.wakeel.json"`)
      .header("cache-control", "no-store")
      .send(file);
  });

  app.post(`${base}/import`, async (request, reply) => {
    const ctx = await requirePermission(deps, request, reply, "bot.create");
    const body = ImportRequest.parse(request.body);
    const agentFile = AgentExport.safeParse(body.file);
    if (agentFile.success) {
      const { spec, dropped } = importableAgentSpec({ ...agentFile.data.spec, name: body.name });
      const result = await deps.db.withWorkspace(ctx.workspaceId, async (tx) => {
        const now = deps.now();
        // The same gates as creating and saving an agent: the plan's agent count and its models.
        await assertSpecInPlan(tx, spec, now);
        await assertWithinPlan(tx, "agents", 1, now);
        const made = await createAgent(tx, { name: body.name, slug: body.slug, spec, createdBy: userOf(ctx) });
        await audit(tx, auditActor(ctx, request), {
          action: "bot.imported",
          target: { type: "bot", id: made.botId },
          meta: { name: body.name, slug: body.slug, kind: "agent", dropped: dropped.length },
        });
        return { bot: toBot(await getBot(tx, made.botId)), unresolved: [], dropped };
      });
      return reply.code(201).send(result);
    }
    const parsed = BotExport.safeParse(body.file);
    if (!parsed.success) {
      throw new AppError(
        "validation_failed",
        {},
        {
          errors: [
            {
              path: "file",
              code: "not_a_bot_export",
              message: "This file is not a bot export from this platform, or it is from a newer version",
            },
          ],
        },
      );
    }
    const { definition } = regenerateIds(parsed.data.definition);
    const result = await deps.db.withWorkspace(ctx.workspaceId, async (tx) => {
      const bot = await createBotFromDefinition(tx, {
        name: body.name,
        slug: body.slug,
        definition,
        createdBy: userOf(ctx),
      });
      // Knowledge bases and tables arrive with phases 8 and 9; until then every reference is unresolved.
      const unresolved = externalReferences(definition);
      await audit(tx, auditActor(ctx, request), {
        action: "bot.imported",
        target: { type: "bot", id: bot.id },
        meta: { name: bot.name, slug: bot.slug, unresolved: unresolved.length },
      });
      return { bot: toBot(bot), unresolved };
    });
    return reply.code(201).send(result);
  });
}
