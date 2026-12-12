import { type ModelProvider, type ModelTier, tierAllows } from "@wakeel/contracts";
import type { Credential } from "./adapters";
import type { CredentialSource, PlanModels } from "./client";
import type { Registry } from "./registry";

/**
 * Platform-managed model keys (ADR-088). Wakeelk holds one key per provider in deployment
 * configuration and pays the provider; customers pick a model and never enter a key.
 */

export type PlatformKeys = Partial<Record<ModelProvider, Omit<Credential, "source">>>;

/** The platform keys as `platformModelEnv` (packages/config) loads them, already revealed. */
export interface PlatformKeyConfig {
  anthropic?: string | undefined;
  openai?: string | undefined;
  google?: string | undefined;
  cohere?: string | undefined;
  teiBaseUrl?: string | undefined;
  teiApiKey?: string | undefined;
}

/** Builds `PlatformKeys` from configuration; a provider with no value is left out. */
export function platformKeysFrom(config: PlatformKeyConfig): PlatformKeys {
  const keys: PlatformKeys = {};
  if (config.anthropic) keys.anthropic = { apiKey: config.anthropic };
  if (config.openai) keys.openai = { apiKey: config.openai };
  if (config.google) keys.google = { apiKey: config.google };
  if (config.cohere) keys.cohere = { apiKey: config.cohere };
  if (config.teiBaseUrl) keys.tei = { apiKey: config.teiApiKey ?? "", baseURL: config.teiBaseUrl };
  return keys;
}

/** Providers that only work with an address as well as a key: offered only when it is set. */
const NEEDS_ADDRESS: ReadonlySet<ModelProvider> = new Set(["tei", "openai-compatible"]);

/**
 * The credential source the services use: the platform's key for every provider it offers; the
 * workspace's own key (stored before ADR-088, or for an endpoint the customer runs itself) only for a
 * provider the platform does not offer. `offeredProviders` is what the Studio and Back Office may
 * show: provider names, never a key.
 */
export function platformCredentials(
  keys: PlatformKeys,
  workspace: Pick<CredentialSource, "workspaceKey">,
): CredentialSource & { offeredProviders(): ModelProvider[] } {
  const offered = new Map<ModelProvider, Omit<Credential, "source">>();
  for (const [provider, key] of Object.entries(keys) as [ModelProvider, Omit<Credential, "source"> | undefined][]) {
    if (!key) continue;
    if (NEEDS_ADDRESS.has(provider) ? !key.baseURL : !key.apiKey) continue;
    offered.set(provider, key);
  }
  return {
    platformKey: async (provider) => offered.get(provider),
    workspaceKey: (workspaceId, provider) => workspace.workspaceKey(workspaceId, provider),
    offeredProviders: () => [...offered.keys()],
  };
}

/**
 * Which models a workspace's plan includes (ADR-088 §3.3). `planTier` reads the plan's highest tier,
 * or null for a workspace on no catalogued plan (not gated). The answer is cached per workspace for
 * `cacheMs`: a model call should not cost a database round trip, and a plan change taking a minute to
 * apply is acceptable.
 */
export function planModels(deps: {
  registry: Registry;
  planTier(workspaceId: string): Promise<ModelTier | null>;
  now?: () => number;
  cacheMs?: number;
}): PlanModels & { tierOf(workspaceId: string): Promise<ModelTier | null> } {
  const now = deps.now ?? Date.now;
  const cacheMs = deps.cacheMs ?? 60_000;
  const cache = new Map<string, { tier: ModelTier | null; until: number }>();
  async function tierOf(workspaceId: string): Promise<ModelTier | null> {
    const hit = cache.get(workspaceId);
    if (hit && now() < hit.until) return hit.tier;
    const tier = await deps.planTier(workspaceId);
    cache.set(workspaceId, { tier, until: now() + cacheMs });
    return tier;
  }
  return {
    tierOf,
    async allowsModel(workspaceId, modelId) {
      const model = deps.registry.get(modelId);
      return tierAllows(await tierOf(workspaceId), model.tier);
    },
  };
}
