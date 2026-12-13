import {
  AppError,
  agentSecrets,
  type BotManifest,
  ConfigEnv,
  type ConfigVariableResponse,
  SetConfigValueRequest,
} from "@wakeel/contracts";
import {
  deleteConfigValue,
  findAgentDraft,
  getBot,
  getDraftDoc,
  listConfigValues,
  putConfigValue,
  type Tx,
} from "@wakeel/db";
import { audit } from "@wakeel/telemetry";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { BotParams, pathParams } from "../params";
import { type ActorContext, auditActor, requirePermission, type StudioDeps } from "../studio";

/**
 * `:env/:key` name what to write, like a form's fields, so a bad one is a field error (400); only the
 * bot id is an id that answers `not_found` (ADR-103 §4).
 */
const ValueParams = z.object({
  env: ConfigEnv,
  key: z.string().regex(/^[A-Z][A-Z0-9_]{0,63}$/),
});

const userOf = (ctx: ActorContext) => (ctx.type === "user" ? ctx.session.user.id : null);

interface Declaration {
  key: string;
  secret: boolean;
  description: string | null;
}

/**
 * The keys a bot declares. An agent's are the secrets its draft spec names, each secret (ADR-099
 * §2); a workflow bot's are its draft manifest's (ADR-037 §2). An undeclared key cannot be set.
 */
async function declarations(tx: Tx, botId: string): Promise<Declaration[]> {
  await getBot(tx, botId);
  const agent = await findAgentDraft(tx, botId);
  if (agent) return agentSecrets(agent.spec).map((s) => ({ key: s.name, secret: true, description: null }));
  const manifest = (await getDraftDoc(tx, botId, "manifest", "manifest")).doc as BotManifest;
  return manifest.configVars.map((c) => ({ key: c.key, secret: c.secret, description: c.description ?? null }));
}

async function declared(tx: Tx, botId: string, key: string) {
  return (await declarations(tx, botId)).find((c) => c.key === key);
}

/**
 * Builders set settings with `bot.update`; a secret also needs `secret.write`, which builders do not
 * have (ADR-037 §2). The secret check needs the manifest, so it runs after the first guard.
 */
async function guardWrite(
  deps: StudioDeps,
  request: FastifyRequest,
  reply: FastifyReply,
  { undeclared = false }: { undeclared?: boolean } = {},
) {
  const ctx = await requirePermission(deps, request, reply, "bot.update");
  const p = { ...pathParams(BotParams, request), ...ValueParams.parse(request.params) };
  const decl = await deps.db.withWorkspace(ctx.workspaceId, (tx) => declared(tx, p.botId, p.key));
  // A value whose key is no longer declared can still be deleted; it counts as secret.
  if (!decl && undeclared) {
    await requirePermission(deps, request, reply, "secret.write");
    return { ctx, p, secret: true };
  }
  if (!decl) {
    throw new AppError(
      "validation_failed",
      {},
      { errors: [{ path: "key", code: "not_declared", message: `Declare ${p.key} in the bot's settings first` }] },
    );
  }
  if (decl.secret) await requirePermission(deps, request, reply, "secret.write");
  return { ctx, p, secret: decl.secret };
}

/** Config variable values per environment (task 7.3, ADR-037). Secret values are never returned. */
export async function configVarRoutes(app: FastifyInstance, deps: StudioDeps): Promise<void> {
  const base = "/v1/workspaces/:workspaceId/bots/:botId/config";

  app.get(base, async (request, reply) => {
    const ctx = await requirePermission(deps, request, reply, "bot.read");
    const { botId } = pathParams(BotParams, request);
    const data = await deps.db.withWorkspace(ctx.workspaceId, async (tx) => {
      const declared = await declarations(tx, botId);
      const stored = await listConfigValues(tx, deps.keyring, ctx.workspaceId, botId);
      const keys = [...new Set([...declared.map((c) => c.key), ...stored.map((s) => s.key)])];
      return keys.map((key): ConfigVariableResponse => {
        const decl = declared.find((c) => c.key === key);
        const secret = decl?.secret ?? stored.find((s) => s.key === key)?.isSecret ?? true;
        const state = (env: ConfigEnv) => {
          const v = stored.find((s) => s.key === key && s.env === env);
          return {
            set: v !== undefined,
            // A key declared secret now hides even a value stored while it was a setting.
            value: v && !secret ? v.value : null,
            updatedAt: v ? v.updatedAt.toISOString() : null,
          };
        };
        return {
          key,
          secret,
          description: decl?.description ?? null,
          declared: decl !== undefined,
          draft: state("draft"),
          production: state("production"),
        };
      });
    });
    return { data, nextCursor: null };
  });

  app.put(`${base}/:env/:key`, async (request, reply) => {
    const { ctx, p, secret } = await guardWrite(deps, request, reply);
    const { value } = SetConfigValueRequest.parse(request.body);
    await deps.db.withWorkspace(ctx.workspaceId, async (tx) => {
      await putConfigValue(tx, deps.keyring, {
        workspaceId: ctx.workspaceId,
        botId: p.botId,
        env: p.env,
        key: p.key,
        value,
        isSecret: secret,
        userId: userOf(ctx),
      });
      await audit(tx, auditActor(ctx, request), {
        action: "config_var.set",
        target: { type: "bot", id: p.botId },
        meta: { key: p.key, env: p.env, secret },
      });
    });
    return reply.code(204).send();
  });

  app.delete(`${base}/:env/:key`, async (request, reply) => {
    const { ctx, p, secret } = await guardWrite(deps, request, reply, { undeclared: true });
    await deps.db.withWorkspace(ctx.workspaceId, async (tx) => {
      await deleteConfigValue(tx, p.botId, p.env, p.key);
      await audit(tx, auditActor(ctx, request), {
        action: "config_var.deleted",
        target: { type: "bot", id: p.botId },
        meta: { key: p.key, env: p.env, secret },
      });
    });
    return reply.code(204).send();
  });
}
