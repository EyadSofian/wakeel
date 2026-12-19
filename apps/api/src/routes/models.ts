import {
  AppError,
  FIELD_ERRORS,
  fill,
  MODEL_PROVIDERS,
  ModelDefaultsRequest,
  type ModelKeyStatus,
  ModelProvider,
  type ModelSummary,
  type ModelTier,
  modelBaseUrlSecret,
  modelKeySecret,
  PutModelKeyRequest,
  tierAllows,
} from "@wakeel/contracts";
import {
  deleteSecret,
  effectiveModelTier,
  getWorkspace,
  type Keyring,
  listSecrets,
  readSecretValue,
  storeSecretValue,
  type Tx,
  updateWorkspace,
} from "@wakeel/db";
import { type Registry, registry as shippedRegistry } from "@wakeel/llm";
import { audit } from "@wakeel/telemetry";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { pathParams } from "../params";
import { auditActor, requireMember, type StudioDeps } from "../studio";

const ProviderParams = z.object({ provider: ModelProvider });

export interface ModelDeps {
  studio: StudioDeps;
  /** Seals provider keys in workspace_secrets (task 1.5). */
  keyring: Keyring;
  registry?: Registry;
  /** Providers Wakeelk has keys for (ADR-088 §3.1). Absent: none, so only workspace keys count. */
  platform?: { offeredProviders(): readonly ModelProvider[] };
}

/**
 * Settings → Models (task 6.2, ADR-088): the registry's models with whether the workspace can use
 * them (a platform key, or its own for a provider the platform does not offer) and whether its plan
 * includes them, and the default, utility and rerank models. The `/model-keys` routes remain for
 * providers the platform does not offer; keys are write-only (only their last four characters come
 * back).
 */
export async function modelRoutes(app: FastifyInstance, deps: ModelDeps): Promise<void> {
  const registry = deps.registry ?? shippedRegistry;
  const base = "/v1/workspaces/:workspaceId";

  async function keyStatuses(tx: Tx, workspaceId: string): Promise<ModelKeyStatus[]> {
    const stored = new Map((await listSecrets(tx)).map((s) => [s.name, s]));
    return Promise.all(
      MODEL_PROVIDERS.map(async (provider) => {
        const summary = stored.get(modelKeySecret(provider));
        if (!summary) return { provider, set: false, last4: null, baseUrl: null, updatedAt: null };
        const key = await readSecretValue(tx, deps.keyring, workspaceId, modelKeySecret(provider));
        const baseUrl = stored.has(modelBaseUrlSecret(provider))
          ? ((await readSecretValue(tx, deps.keyring, workspaceId, modelBaseUrlSecret(provider)))?.reveal() ?? null)
          : null;
        return {
          provider,
          set: true,
          last4: key ? key.reveal().slice(-4) : null,
          baseUrl,
          updatedAt: summary.updatedAt.toISOString(),
        };
      }),
    );
  }

  const now = () => deps.studio.now();

  app.get(`${base}/models`, async (request, reply) => {
    const ctx = await requireMember(deps.studio, request, reply, "bot.read");
    const offered = new Set(deps.platform?.offeredProviders() ?? []);
    const { keys, tier } = await deps.studio.db.withWorkspace(ctx.workspaceId, async (tx) => {
      const names = new Set((await listSecrets(tx)).map((s) => s.name));
      return {
        keys: new Set(MODEL_PROVIDERS.filter((p) => offered.has(p) || names.has(modelKeySecret(p)))),
        tier: await effectiveModelTier(tx, now()),
      };
    });
    const data: ModelSummary[] = registry.models().map((m) => ({
      id: m.id,
      provider: m.provider,
      kind: m.kind,
      contextWindow: m.contextWindow,
      capabilities: m.capabilities,
      autonomy: m.autonomy,
      prices: m.prices ? { inputPerMTok: m.prices.inputPerMTok, outputPerMTok: m.prices.outputPerMTok } : null,
      tier: m.tier,
      available: keys.has(m.provider),
      inPlan: tierAllows(tier, m.tier),
      keySet: keys.has(m.provider),
    }));
    return { data, nextCursor: null };
  });

  app.get(`${base}/model-keys`, async (request, reply) => {
    const ctx = await requireMember(deps.studio, request, reply, "secret.read");
    const data = await deps.studio.db.withWorkspace(ctx.workspaceId, (tx) => keyStatuses(tx, ctx.workspaceId));
    return { data, nextCursor: null };
  });

  app.put(`${base}/model-keys/:provider`, async (request, reply) => {
    const ctx = await requireMember(deps.studio, request, reply, "secret.write");
    const { provider } = pathParams(ProviderParams, request);
    const body = PutModelKeyRequest.parse(request.body);
    if ((provider === "openai-compatible" || provider === "tei") && !body.baseUrl)
      throw new AppError(
        "validation_failed",
        {},
        {
          errors: [{ path: "baseUrl", code: "required", message: FIELD_ERRORS.providerAddressRequired }],
        },
      );
    const status = await deps.studio.db.withWorkspace(ctx.workspaceId, async (tx) => {
      await storeSecretValue(tx, deps.keyring, {
        workspaceId: ctx.workspaceId,
        name: modelKeySecret(provider),
        value: body.apiKey,
      });
      if ((provider === "openai-compatible" || provider === "tei") && body.baseUrl)
        await storeSecretValue(tx, deps.keyring, {
          workspaceId: ctx.workspaceId,
          name: modelBaseUrlSecret(provider),
          value: body.baseUrl,
        });
      // The secret's name only; never its value (task 1.6).
      await audit(tx, auditActor(ctx, request), {
        action: "secret.written",
        target: { type: "secret", id: modelKeySecret(provider) },
        meta: { provider },
      });
      return (await keyStatuses(tx, ctx.workspaceId)).find((s) => s.provider === provider);
    });
    return reply.header("cache-control", "no-store").send(status);
  });

  app.delete(`${base}/model-keys/:provider`, async (request, reply) => {
    const ctx = await requireMember(deps.studio, request, reply, "secret.write");
    const { provider } = pathParams(ProviderParams, request);
    await deps.studio.db.withWorkspace(ctx.workspaceId, async (tx) => {
      await deleteSecret(tx, modelKeySecret(provider));
      if (provider === "openai-compatible" || provider === "tei")
        await deleteSecret(tx, modelBaseUrlSecret(provider)).catch(() => undefined);
      await audit(tx, auditActor(ctx, request), {
        action: "secret.deleted",
        target: { type: "secret", id: modelKeySecret(provider) },
        meta: { provider },
      });
    });
    return reply.code(204).send();
  });

  app.put(`${base}/model-defaults`, async (request, reply) => {
    const ctx = await requireMember(deps.studio, request, reply, "workspace.update");
    const body = ModelDefaultsRequest.parse(request.body);
    const errors = (["defaultModel", "utilityModel", "rerankModel"] as const).flatMap((field) => {
      const id = body[field];
      if (id === null || id === undefined) return [];
      const model = registry.models().find((m) => m.id === id);
      if (!model)
        return [{ path: field, code: "unknown_model", message: fill(FIELD_ERRORS.unknownModel, { model: id }) }];
      if (model.kind !== (field === "rerankModel" ? "rerank" : "chat"))
        return [
          {
            path: field,
            code: "wrong_kind",
            message: fill(FIELD_ERRORS.wrongModelKind, {
              model: id,
              kind: field === "rerankModel" ? "rerank" : "chat",
            }),
          },
        ];
      return [];
    });
    if (errors.length > 0) throw new AppError("validation_failed", {}, { errors });
    const settings = await deps.studio.db.withWorkspace(ctx.workspaceId, async (tx) => {
      // ADR-088 §3.3: a model is chosen only from the plan's tiers.
      const tier: ModelTier | null = await effectiveModelTier(tx, now());
      const outside = (["defaultModel", "utilityModel", "rerankModel"] as const).flatMap((field) => {
        const id = body[field];
        const model = id ? registry.models().find((m) => m.id === id) : undefined;
        return model && !tierAllows(tier, model.tier)
          ? [
              {
                path: field,
                code: "model_not_in_plan",
                message: fill(FIELD_ERRORS.modelNotInPlan, { model: model.id }),
              },
            ]
          : [];
      });
      if (outside.length > 0) throw new AppError("validation_failed", {}, { errors: outside });
      const before = await getWorkspace(tx);
      const next = {
        ...before.settings,
        ...(body.rerankModel === undefined ? {} : { rerankModel: body.rerankModel ?? undefined }),
        ...(body.defaultModel === null ? { defaultModel: undefined } : { defaultModel: body.defaultModel }),
        ...(body.utilityModel === null ? { utilityModel: undefined } : { utilityModel: body.utilityModel }),
      };
      for (const k of ["defaultModel", "utilityModel", "rerankModel"] as const)
        if (next[k] === undefined) delete next[k];
      const after = await updateWorkspace(tx, { settings: next });
      await audit(tx, auditActor(ctx, request), {
        action: "workspace.updated",
        target: { type: "workspace", id: after.id },
        meta: { defaultModel: body.defaultModel, utilityModel: body.utilityModel },
      });
      return after.settings;
    });
    return {
      defaultModel: settings.defaultModel ?? null,
      utilityModel: settings.utilityModel ?? null,
      ...(settings.rerankModel ? { rerankModel: settings.rerankModel } : {}),
    };
  });
}
