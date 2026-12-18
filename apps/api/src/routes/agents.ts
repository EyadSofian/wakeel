import { draftAgent, draftPopups, maskList, maskValues, mcpClient, pinTool } from "@wakeel/agents";
import { SSE_HEADERS } from "@wakeel/bridge";
import {
  ACTIVITY_DAYS,
  AGENT_SPEC_VERSION,
  AgentActivity,
  AgentRunEvent,
  AgentSpec,
  AppError,
  ApprovalDecision,
  BotId,
  ChannelId,
  DEFAULT_AGENT_MODEL,
  FIELD_ERRORS,
  fill,
  type Json,
  McpToolsRequest,
  McpToolsResponse,
  PopupDraftRequest,
  PopupDraftResponse,
  TurnId,
  tierAllows,
  UserData,
} from "@wakeel/contracts";
import {
  agentActivity,
  agentReferenceIssues,
  assertWithinPlan,
  createAgent,
  effectiveModelTier,
  ensureEmulatorConnection,
  findConversation,
  getAgentDraft,
  getBot,
  getWorkspace,
  listAgentRuns,
  listAgents,
  listArchivedAgents,
  listDocuments,
  listKnowledgeBases,
  listTurnEvents,
  loadConfigEnv,
  publishAgent,
  purgeAt,
  saveAgentDraft,
  sql,
  type Tx,
} from "@wakeel/db";
import { getChannelRow } from "@wakeel/inbox/store";
import { type LlmClient, registry } from "@wakeel/llm";
import { turnKnowledge } from "@wakeel/retrieval/service";
import { audit } from "@wakeel/telemetry";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import type { McpEgress } from "../mcp-egress";
import { etag, expectedRevision } from "../revision";
import { auditActor, requireMember, type StudioDeps } from "../studio";
import type { BridgeContext } from "./bridge/auth";
import { type BridgeDeps, inbound } from "./bridge/index";

/**
 * Studio v2 agents (ADR-079). Every route runs as the signed-in builder, scoped to the workspace in
 * the path:
 *
 * - list and create agents; read and save the draft spec with `ETag` / `If-Match` on its revision;
 * - the Architect drafts or changes the spec from a plain description;
 * - publish the draft as a version;
 * - the test chat: approvals for paused actions and the live run events (SSE), next to the
 *   emulator's message route, on the builder's own draft connection;
 * - Runs: recent turns and each turn's events;
 * - "Load tools" for an MCP server, through egress (ADR-109 §4).
 */

export interface AgentRoutesDeps {
  studio: StudioDeps;
  bridge: BridgeDeps;
  llm: Pick<LlmClient, "chatModel" | "embed" | "rerank">;
  /** MCP servers through egress (ADR-109 §4); absent, "Load tools" says egress is not set up. */
  mcpEgress?: McpEgress;
}

/**
 * Refuses a spec whose main or specialist model is above the workspace's plan (ADR-088 §3.3), so the
 * builder hears it when saving rather than from a failed live turn. Fallbacks are not checked: the
 * runtime gate covers only the requested model too. Unknown ids are left to the runtime's own error.
 */
export async function assertSpecInPlan(tx: Tx, spec: unknown, now: Date): Promise<void> {
  const parsed = AgentSpec.safeParse(spec);
  if (!parsed.success) return;
  const tier = await effectiveModelTier(tx, now);
  if (tier === null) return;
  const chosen: { path: string; id: string }[] = [
    { path: "spec.model.id", id: parsed.data.model.id },
    ...parsed.data.subagents.flatMap((s, i) =>
      s.model ? [{ path: `spec.subagents.${i}.model.id`, id: s.model.id }] : [],
    ),
  ];
  const errors = chosen.flatMap(({ path, id }) => {
    const model = registry.models().find((m) => m.id === id);
    return model && !tierAllows(tier, model.tier)
      ? [{ path, code: "model_not_in_plan", message: fill(FIELD_ERRORS.modelNotInPlan, { model: id }) }]
      : [];
  });
  if (errors.length > 0) throw new AppError("validation_failed", {}, { errors });
}

/** The model a new agent gets when the workspace names none. */

const ws = "/v1/workspaces/:workspaceId";
const BotParams = z.object({ botId: BotId });
const TestParams = z.object({ botId: BotId, externalConversationId: z.string().min(1).max(255) });
const RunParams = z.object({ botId: BotId, turnId: TurnId });

const CreateAgentBody = z.strictObject({
  name: z.string().trim().min(1).max(80).optional(),
  description: z.string().trim().max(8000).optional(),
});
const SaveAgentBody = z.strictObject({ spec: z.unknown() });
const ArchitectBody = z.strictObject({
  description: z.string().trim().min(10).max(8000),
  /** `change` edits the current agent; `new` writes it again from the description. */
  mode: z.enum(["new", "change"]).default("new"),
});
const PublishBody = z.strictObject({ label: z.string().trim().min(1).max(80), notes: z.string().max(2000).optional() });
const ApprovalBody = z.strictObject({
  /** Absent: the conversation's own user, as the Bridge does for later messages. */
  userId: z.string().min(1).max(255).optional(),
  user: UserData.optional(),
  decisions: z.array(ApprovalDecision).min(1).max(20),
});
const RunsQuery = z.object({
  before: z.iso.datetime().optional(),
  status: z.enum(["failed"]).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});

/** The starting spec of a new agent: enough to run, ready for the Architect to fill in. */
export function starterSpec(input: { name?: string; description?: string; model: string }): AgentSpec {
  const description = input.description?.trim();
  return AgentSpec.parse({
    specVersion: AGENT_SPEC_VERSION,
    name: input.name ?? "New agent",
    instructions:
      description && description.length >= 20
        ? description
        : "You are a helpful assistant for this business. Answer clearly and briefly, and say when you do not know.",
    model: { id: input.model },
  });
}

function slugFor(name: string): string {
  const base = name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 30);
  const suffix = Math.random().toString(36).slice(2, 8);
  return `${base || "agent"}-${suffix}`.replace(/^-/, "");
}

const CONVERSATION_POLL_MS = 250;
const CONVERSATION_WAIT_MS = 30_000;

export async function agentRoutes(app: FastifyInstance, deps: AgentRoutesDeps): Promise<void> {
  const { studio } = deps;

  app.get(`${ws}/agents`, async (request, reply) => {
    const member = await requireMember(studio, request, reply, "bot.read");
    const agents = await studio.db.withWorkspace(member.workspaceId, (tx) => listAgents(tx));
    return { data: agents.map((a) => ({ ...a, updatedAt: a.updatedAt.toISOString() })) };
  });

  /** ADR-090: archived agents with the date each one is deleted for good. */
  app.get(`${ws}/agents/archived`, async (request, reply) => {
    const member = await requireMember(studio, request, reply, "bot.read");
    const agents = await studio.db.withWorkspace(member.workspaceId, (tx) => listArchivedAgents(tx));
    return {
      data: agents.map((a) => ({
        ...a,
        archivedAt: a.archivedAt.toISOString(),
        purgeAt: purgeAt(a.archivedAt).toISOString(),
      })),
    };
  });

  /** Live traffic per agent per day for the home cards; a day without traffic is a zero. */
  app.get(`${ws}/agents/activity`, async (request, reply) => {
    const member = await requireMember(studio, request, reply, "bot.read");
    const total = ACTIVITY_DAYS * 2;
    const today = new Date(new Date().toISOString().slice(0, 10));
    const days = Array.from({ length: total }, (_, i) =>
      new Date(today.getTime() - (total - 1 - i) * 86_400_000).toISOString().slice(0, 10),
    );
    const rows = await studio.db.withWorkspace(member.workspaceId, (tx) =>
      agentActivity(tx, new Date(`${days[0]}T00:00:00.000Z`)),
    );
    const byBot = new Map<string, { messages: number[]; errors: number[] }>();
    for (const r of rows) {
      const index = days.indexOf(r.day);
      if (index < 0) continue;
      const entry = byBot.get(r.botId) ?? { messages: days.map(() => 0), errors: days.map(() => 0) };
      entry.messages[index] = r.messages;
      entry.errors[index] = r.errors;
      byBot.set(r.botId, entry);
    }
    return AgentActivity.parse({ days, data: [...byBot].map(([botId, v]) => ({ botId, ...v })) });
  });

  app.post(`${ws}/agents`, async (request, reply) => {
    const member = await requireMember(studio, request, reply, "bot.create");
    const body = CreateAgentBody.parse(request.body ?? {});
    const created = await studio.db.withWorkspace(member.workspaceId, async (tx) => {
      const settings = (await getWorkspace(tx)).settings;
      const name = body.name ?? "New agent";
      const spec = starterSpec({
        name,
        ...(body.description ? { description: body.description } : {}),
        model: settings.defaultModel ?? DEFAULT_AGENT_MODEL,
      });
      // ADR-085: a plan's agent count is checked in the same transaction as the insert.
      await assertWithinPlan(tx, "agents", 1, new Date());
      const made = await createAgent(tx, { name, slug: slugFor(name), spec, createdBy: member.session.user.id });
      await audit(tx, auditActor(member, request), {
        action: "bot.created",
        target: { type: "bot", id: made.botId },
        meta: { name, kind: "agent" },
      });
      return made;
    });
    return reply
      .code(201)
      .header("etag", etag(created.draft.rev))
      .send({ botId: created.botId, rev: created.draft.rev, spec: created.draft.spec });
  });

  app.get(`${ws}/bots/:botId/agent`, async (request, reply) => {
    const member = await requireMember(studio, request, reply, "bot.read");
    const { botId } = BotParams.parse(request.params);
    const view = await studio.db.withWorkspace(member.workspaceId, async (tx) => {
      const bot = await getBot(tx, botId);
      const draft = await getAgentDraft(tx, botId).catch((error: unknown) => {
        if (error instanceof AppError && error.code === "not_found") throw new AppError("agent_not_found");
        throw error;
      });
      return { bot, draft, issues: await agentReferenceIssues(tx, botId, draft.spec) };
    });
    return reply.header("etag", etag(view.draft.rev)).send({
      botId,
      rev: view.draft.rev,
      spec: view.draft.spec,
      updatedAt: view.draft.updatedAt.toISOString(),
      publishedVersionId: view.bot.publishedVersionId,
      issues: view.issues,
    });
  });

  app.put(`${ws}/bots/:botId/agent`, async (request, reply) => {
    const member = await requireMember(studio, request, reply, "bot.update");
    const { botId } = BotParams.parse(request.params);
    const expectedRev = expectedRevision(request);
    const { spec } = SaveAgentBody.parse(request.body);
    const draft = await studio.db.withWorkspace(member.workspaceId, async (tx) => {
      await assertSpecInPlan(tx, spec, studio.now());
      return saveAgentDraft(tx, { botId, expectedRev, spec, userId: member.session.user.id });
    });
    return reply
      .header("etag", etag(draft.rev))
      .send({ botId, rev: draft.rev, spec: draft.spec, updatedAt: draft.updatedAt.toISOString() });
  });

  // ADR-109 §4: the server's tools, ready to pin. Secrets come from the draft values, the server is
  // reached only through egress, and nothing is stored: the spec changes when the builder saves.
  app.post(`${ws}/bots/:botId/agent/mcp/tools`, async (request, reply) => {
    const member = await requireMember(studio, request, reply, "bot.update");
    const { botId } = BotParams.parse(request.params);
    const body = McpToolsRequest.parse(request.body);
    const config = await studio.db.withWorkspace(member.workspaceId, async (tx) => {
      await getAgentDraft(tx, botId);
      return loadConfigEnv(tx, studio.keyring, member.workspaceId, botId, "draft");
    });
    const headers: Record<string, string> = {};
    const used: string[] = [];
    const wanted = { ...body.headers, ...(body.auth ? { Authorization: body.auth } : {}) };
    for (const [name, value] of Object.entries(wanted)) {
      if (typeof value === "string") headers[name] = value;
      else {
        const plain = config.values[value.secret];
        if (plain === undefined) throw new AppError("agent_secret_missing", { key: value.secret });
        headers[name] = plain;
        used.push(plain);
      }
    }
    if (body.auth) headers["Authorization"] = `Bearer ${headers["Authorization"]}`;
    const mask = maskList([...used, ...config.secrets]);
    if (!deps.mcpEgress)
      throw new AppError("agent_mcp_failed", { host: new URL(body.url).host, message: "egress is not set up" });
    const client = mcpClient({ send: deps.mcpEgress(member.workspaceId) });
    try {
      const listed = await client.listTools(
        { url: body.url, headers, timeoutMs: body.timeoutMs, key: "studio" },
        AbortSignal.timeout(body.timeoutMs * 4),
      );
      return reply.send(
        McpToolsResponse.parse(maskValues({ server: listed.server, tools: listed.tools.map(pinTool) }, mask)),
      );
    } catch (err) {
      // A server may repeat the credential it was sent in its error, and the error reaches the Studio.
      if (err instanceof AppError && err.code === "agent_mcp_failed")
        throw new AppError("agent_mcp_failed", maskValues(err.params, mask));
      throw err;
    }
  });

  app.post(`${ws}/bots/:botId/agent/architect`, async (request, reply) => {
    const member = await requireMember(studio, request, reply, "bot.update");
    const { botId } = BotParams.parse(request.params);
    const expectedRev = expectedRevision(request);
    const body = ArchitectBody.parse(request.body);
    const context = await studio.db.withWorkspace(member.workspaceId, async (tx) => {
      const draft = await getAgentDraft(tx, botId);
      const settings = (await getWorkspace(tx)).settings;
      const kbs = await listKnowledgeBases(tx, botId);
      const knowledge = await Promise.all(
        kbs.map(async (kb) => ({
          kbId: kb.id,
          name: kb.name,
          files: (await listDocuments(tx, { kbId: kb.id }))
            .map((d) => d.title)
            .filter(Boolean)
            .slice(0, 30),
        })),
      );
      return { draft, knowledge, model: settings.defaultModel ?? DEFAULT_AGENT_MODEL };
    });
    const excerpts = await companyExcerpts(studio, deps.llm, member.workspaceId, botId, context.knowledge);
    const model = await deps.llm.chatModel({
      model: context.model,
      reasoning: "low",
      // One structured answer and no tools: Chat Completions, which the Architect has always used.
      chatCompletions: true,
      purpose: "agent.architect",
      context: { workspaceId: member.workspaceId, mode: "emulator", botId },
    });
    let result: Awaited<ReturnType<typeof draftAgent>>;
    try {
      result = await draftAgent(
        model,
        {
          description: body.description,
          knowledge: context.knowledge,
          model: context.model,
          ...(excerpts.length ? { excerpts } : {}),
          ...(body.mode === "change" ? { current: context.draft.spec } : {}),
        },
        AbortSignal.timeout(120_000),
      );
    } catch (cause) {
      if (cause instanceof AppError) throw cause;
      throw new AppError("architect_failed", {}, { cause });
    }
    const saved = await studio.db.withWorkspace(member.workspaceId, (tx) =>
      saveAgentDraft(tx, { botId, expectedRev, spec: result.spec, userId: member.session.user.id }),
    );
    return reply
      .header("etag", etag(saved.rev))
      .send({ botId, rev: saved.rev, spec: saved.spec, updatedAt: saved.updatedAt.toISOString(), notes: result.notes });
  });

  /**
   * ADR-124 §4: proposes popups for a web chat channel from the pages its agent knows. One structured
   * call on the workspace's default model, metered as builder help (emulator), never as live traffic.
   * Saves nothing: the builder reviews the proposals and saves the widget themselves.
   */
  app.post(`${ws}/channels/:channelId/widget/popups/draft`, async (request, reply) => {
    const member = await requireMember(studio, request, reply, "inbox.manage_channels");
    const { channelId } = z.object({ channelId: ChannelId }).parse(request.params);
    const body = PopupDraftRequest.parse(request.body ?? {});
    const context = await studio.db.withWorkspace(member.workspaceId, async (tx) => {
      const channel = await getChannelRow(tx, channelId);
      if (channel.kind !== "web_chat") throw new AppError("not_found");
      if (!channel.botId)
        throw new AppError(
          "validation_failed",
          {},
          { detail: "Choose the agent this web chat talks to, then draft its popups." },
        );
      const botId = channel.botId;
      const draft = await getAgentDraft(tx, botId);
      const kbs = await listKnowledgeBases(tx, botId);
      const pages: { url: string; title: string }[] = [];
      for (const kb of kbs) {
        for (const d of await listDocuments(tx, { kbId: kb.id })) {
          if (/^https?:\/\//i.test(d.uri)) pages.push({ url: d.uri, title: d.title });
        }
      }
      const settings = (channel.settings ?? {}) as Record<string, unknown>;
      const spec = AgentSpec.safeParse(draft.spec);
      return {
        botId,
        pages,
        kbIds: kbs.map((kb) => ({ kbId: kb.id })),
        agent: spec.success ? { name: spec.data.name, summary: spec.data.summary } : { name: "Assistant" },
        language: body.language ?? (settings["language"] === "en" ? "en" : "ar"),
        model: (await getWorkspace(tx)).settings.defaultModel ?? DEFAULT_AGENT_MODEL,
      } as const;
    });
    if (context.pages.length === 0) throw new AppError("popup_draft_no_pages");
    const excerpts = await companyExcerpts(studio, deps.llm, member.workspaceId, context.botId, context.kbIds);
    const model = await deps.llm.chatModel({
      model: context.model,
      reasoning: "low",
      chatCompletions: true,
      purpose: "web_chat.popup_draft",
      context: { workspaceId: member.workspaceId, mode: "emulator", botId: context.botId },
    });
    try {
      const result = await draftPopups(
        model,
        {
          agent: context.agent,
          language: context.language,
          pages: context.pages,
          ...(excerpts.length ? { excerpts: excerpts.slice(0, 8) } : {}),
        },
        AbortSignal.timeout(90_000),
      );
      return reply.send(PopupDraftResponse.parse({ ...result, pagesRead: Math.min(context.pages.length, 200) }));
    } catch (cause) {
      if (cause instanceof AppError) throw cause;
      throw new AppError("popup_draft_failed", {}, { cause });
    }
  });

  app.post(`${ws}/bots/:botId/agent/publish`, async (request, reply) => {
    const member = await requireMember(studio, request, reply, "bot.publish");
    const { botId } = BotParams.parse(request.params);
    const body = PublishBody.parse(request.body);
    const version = await studio.db.withWorkspace(member.workspaceId, async (tx) => {
      const published = await publishAgent(tx, {
        botId,
        label: body.label,
        ...(body.notes ? { notes: body.notes } : {}),
        userId: member.session.user.id,
      });
      await audit(tx, auditActor(member, request), {
        action: "bot.published",
        target: { type: "bot", id: botId },
        meta: { versionId: published.id, number: published.number, label: published.label, kind: "agent" },
      });
      return published;
    });
    return reply.code(201).send({ ...version, createdAt: version.createdAt.toISOString() });
  });

  // Test chat ------------------------------------------------------------------------------------

  /** The builder's draft connection for this bot, as a Bridge context (the emulator's, ADR-025). */
  async function testContext(request: FastifyRequest, reply: FastifyReply): Promise<BridgeContext & { botId: string }> {
    const member = await requireMember(studio, request, reply, "bot.update");
    const { botId } = TestParams.parse(request.params);
    const connection = await studio.db.withWorkspace(member.workspaceId, async (tx) => {
      await getAgentDraft(tx, botId);
      return ensureEmulatorConnection(tx, { botId, sessionId: member.session.sessionId });
    });
    return { workspaceId: member.workspaceId, connection, botId };
  }

  app.post(`${ws}/bots/:botId/agent/test/:externalConversationId/approval`, async (request, reply) => {
    const ctx = await testContext(request, reply);
    const body = ApprovalBody.parse(request.body);
    return inbound(deps.bridge, ctx, request, reply, {
      operation: "sendEvent",
      body,
      userId: body.userId,
      user: body.user,
      kind: "event",
      payload: { name: "agent.approval", payload: { decisions: body.decisions } as unknown as Json },
    });
  });

  /**
   * The test chat's live run view: every event the agent emits for this conversation, as SSE, until
   * the client goes away. Frames are `event: agent` with `data: { turnId, event }`.
   */
  app.get(`${ws}/bots/:botId/agent/test/:externalConversationId/events`, async (request, reply) => {
    const ctx = await testContext(request, reply);
    const { externalConversationId } = TestParams.parse(request.params);
    // The Studio opens this stream as it sends the first message, which is what creates the
    // conversation: wait for it briefly instead of refusing.
    let conversation: Awaited<ReturnType<typeof findConversation>>;
    for (let waited = 0; ; waited += CONVERSATION_POLL_MS) {
      conversation = await studio.db.withWorkspace(ctx.workspaceId, (tx) =>
        findConversation(tx, ctx.connection.id, externalConversationId),
      );
      if (conversation || waited >= CONVERSATION_WAIT_MS || request.raw.destroyed) break;
      await new Promise((r) => setTimeout(r, CONVERSATION_POLL_MS));
    }
    if (!conversation) throw new AppError("not_found");
    reply.hijack();
    const res = reply.raw;
    res.writeHead(200, { ...SSE_HEADERS, "x-request-id": request.id });
    res.write(": open\n\n");
    const stop = await deps.bridge.signals.listen(`agent-events:${conversation.id}`, (raw) => {
      if (res.destroyed) return;
      try {
        const frame = z.object({ turnId: TurnId, event: AgentRunEvent }).parse(JSON.parse(raw));
        res.write(`event: agent\ndata: ${JSON.stringify(frame)}\n\n`);
      } catch {
        // A malformed frame is dropped; the stored events stay the record.
      }
    });
    const ping = setInterval(() => res.write(": ping\n\n"), 15_000);
    ping.unref();
    request.raw.on("close", () => {
      clearInterval(ping);
      void stop();
    });
  });

  // Runs -----------------------------------------------------------------------------------------

  app.get(`${ws}/bots/:botId/agent/runs`, async (request, reply) => {
    const member = await requireMember(studio, request, reply, "conversation.read");
    const { botId } = BotParams.parse(request.params);
    const query = RunsQuery.parse(request.query);
    const runs = await studio.db.withWorkspace(member.workspaceId, (tx) =>
      listAgentRuns(tx, {
        botId,
        ...(query.before ? { before: query.before } : {}),
        ...(query.status ? { status: query.status } : {}),
        ...(query.limit ? { limit: query.limit } : {}),
      }),
    );
    const data = runs.map((r) => ({ ...r, startedAt: r.startedAt.toISOString() }));
    return { data, nextBefore: data.length > 0 ? (data.at(-1)?.startedAt ?? null) : null };
  });

  app.get(`${ws}/bots/:botId/agent/runs/:turnId`, async (request, reply) => {
    const member = await requireMember(studio, request, reply, "conversation.read");
    const { botId, turnId } = RunParams.parse(request.params);
    return studio.db.withWorkspace(member.workspaceId, async (tx) => {
      const events = await listTurnEvents(tx, turnId);
      const first = await tx.execute(
        sql`select conversation_id from agent_events where turn_id = ${turnId} and bot_id = ${botId} limit 1`,
      );
      const conversationId = first.rows[0]?.["conversation_id"];
      if (!conversationId) throw new AppError("not_found");
      const messages = await tx.execute(sql`select id, direction, payload, turn_id, created_at from messages
        where conversation_id = ${String(conversationId)} order by seq desc limit 40`);
      return {
        turnId,
        conversationId,
        events,
        messages: messages.rows.reverse().map((m) => ({
          id: m["id"],
          direction: m["direction"],
          payload: m["payload"],
          turnId: m["turn_id"],
          createdAt: new Date(m["created_at"] as string).toISOString(),
        })),
      };
    });
  });
}

/** What the Architect asks the company's knowledge, to learn who the company is (ADR-081 §3). */
export const PROFILE_QUERIES = [
  "about the company, who we are, our story",
  "products and services we offer",
  "who our customers are and the industries we serve",
  "contact, locations, opening hours",
  "من نحن ونبذة عن الشركة وخدماتها",
];

/**
 * Passages from the agent's own knowledge bases for the Architect: a few broad questions, the best
 * passages of each, without repeats. Knowledge that is still indexing, or a search that fails,
 * means fewer excerpts, never a failed draft.
 */
async function companyExcerpts(
  studio: StudioDeps,
  llm: Pick<LlmClient, "embed" | "rerank">,
  workspaceId: string,
  botId: string,
  knowledge: { kbId: string }[],
): Promise<{ source: string; text: string }[]> {
  if (knowledge.length === 0) return [];
  const search = turnKnowledge({ db: studio.db, llm }, { workspaceId, botId, mode: "emulator" }, () => undefined);
  const kbIds = knowledge.map((k) => k.kbId).slice(0, 20);
  const seen = new Set<string>();
  const out: { source: string; text: string }[] = [];
  for (const query of PROFILE_QUERIES) {
    try {
      const { passages } = await search.search({ query, kbIds, topK: 4 });
      for (const p of passages) {
        if (seen.has(p.chunkId)) continue;
        seen.add(p.chunkId);
        out.push({ source: p.uri ?? p.title, text: p.text });
      }
    } catch {
      // A knowledge base without an embedding key or still empty: draft from what there is.
    }
  }
  return out.slice(0, 16);
}
