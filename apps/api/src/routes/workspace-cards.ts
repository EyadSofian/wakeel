import { httpToolTarget, maskList, maskValues } from "@wakeel/agents";
import {
  AppError,
  BotId,
  PublishWorkspaceCard,
  validateJson,
  WorkspaceCardId,
  WorkspaceCardLiveTest,
  WorkspaceCardTest,
  WorkspaceCardVersion,
} from "@wakeel/contracts";
import { getAgentDraft, getWorkspaceCard, listWorkspaceCards, loadConfigEnv, publishWorkspaceCard } from "@wakeel/db";
import { audit } from "@wakeel/telemetry";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { StudioEgress } from "../mcp-egress";
import { auditActor, requireMember, type StudioDeps } from "../studio";

const path = "/v1/workspaces/:workspaceId/workspace-cards";
const PageQuery = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(30),
  after: WorkspaceCardId.optional(),
});
const VersionParams = z.object({ id: WorkspaceCardId, version: z.coerce.number().int().positive() });
const Page = z.object({ data: z.array(WorkspaceCardVersion), next: WorkspaceCardId.nullable() });
const Passed = z.object({ passed: z.literal(true) });

export async function workspaceCardRoutes(
  app: FastifyInstance,
  options: { studio: StudioDeps; egress?: StudioEgress | undefined },
): Promise<void> {
  const { studio, egress } = options;
  app.get(path, async (request, reply) => {
    const member = await requireMember(studio, request, reply, "bot.read");
    const { limit, after } = PageQuery.parse(request.query);
    const cards = await studio.db.withWorkspace(member.workspaceId, (tx) => listWorkspaceCards(tx, limit + 1, after));
    const data = cards.slice(0, limit);
    return Page.parse({ data, next: cards.length > limit ? data.at(-1)?.id : null });
  });

  app.get(`${path}/:id/:version`, async (request, reply) => {
    const member = await requireMember(studio, request, reply, "bot.read");
    const { id, version } = VersionParams.parse(request.params);
    return WorkspaceCardVersion.parse(
      await studio.db.withWorkspace(member.workspaceId, (tx) => getWorkspaceCard(tx, id, version)),
    );
  });

  app.post(`${path}/test`, async (request, reply) => {
    await requireMember(studio, request, reply, "bot.update");
    WorkspaceCardTest.parse(request.body);
    return Passed.parse({ passed: true });
  });

  app.post("/v1/workspaces/:workspaceId/bots/:botId/agent/workspace-cards/live-test", async (request, reply) => {
    const member = await requireMember(studio, request, reply, "bot.update");
    const { botId } = z.object({ botId: BotId }).parse(request.params);
    const { definition, input } = WorkspaceCardLiveTest.parse(request.body);
    const tool = definition.tool;
    if (!egress || tool.kind !== "http") throw new AppError("workspace_card_test_failed");
    const config = await studio.db.withWorkspace(member.workspaceId, async (tx) => {
      await getAgentDraft(tx, botId);
      return loadConfigEnv(tx, studio.keyring, member.workspaceId, botId, "draft");
    });
    const headers: Record<string, string> = { accept: "application/json" };
    for (const [name, value] of Object.entries(tool.headers)) {
      if (typeof value === "string" || "endUser" in value) throw new AppError("workspace_card_test_failed");
      const plain = config.values[value.secret];
      if (plain === undefined) throw new AppError("agent_secret_missing", { key: value.secret });
      headers[name] = plain;
    }
    const { url } = httpToolTarget(tool, input);
    const received = await egress(member.workspaceId, {
      method: "GET",
      url,
      headers,
      timeoutMs: tool.timeoutMs,
      signal: AbortSignal.timeout(tool.timeoutMs + 2_000),
    }).catch(() => {
      throw new AppError("workspace_card_test_failed");
    });
    if (received.status < 200 || received.status >= 300) throw new AppError("workspace_card_test_failed");
    let payload: unknown = received.body;
    try {
      payload = JSON.parse(received.body);
    } catch {
      /* A text response can match a declared string output. */
    }
    const safe = maskValues(payload, maskList([...config.secrets, ...Object.values(headers)]));
    if (validateJson(definition.output, safe).length) throw new AppError("workspace_card_output_invalid");
    return Passed.parse({ passed: true });
  });

  app.post(path, async (request, reply) => {
    const member = await requireMember(studio, request, reply, "bot.publish");
    const body = PublishWorkspaceCard.parse(request.body);
    const card = await studio.db.withWorkspace(member.workspaceId, async (tx) => {
      const published = await publishWorkspaceCard(tx, {
        definition: body.fixture.definition,
        previous: body.previous,
      });
      await audit(tx, auditActor(member, request), {
        action: "workspace_card.published",
        target: { type: "workspace_card", id: published.id },
        meta: { version: published.version },
      });
      return published;
    });
    return reply.code(201).send(WorkspaceCardVersion.parse(card));
  });
}
