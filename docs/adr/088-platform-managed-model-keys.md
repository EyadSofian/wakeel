# ADR-088 — Platform-managed model keys

**Status:** accepted (approved by Eyad in writing, 2026-12-12)
**Date:** 2026-12-12
**Owner decision:** Eyad, 2026-12-12: "the customer does not put in a model API key; I give them the API. They choose the model they want, and every API is ours in the background."
**Supersedes:** the BYOK default in architecture §7 and ADR-010 §"Keys"; the "no key" gate added by PR #214 (task p18-6).

## 1. Context

Today every model call resolves a key per workspace (`packages/llm/src/client.ts`, `credential()`): the workspace's own key from `workspace_secrets`, else a platform key **if the plan allows it**. The platform branch exists but is switched off (`platformKeysAllowed: async () => false` in `packages/retrieval/adapters/service.ts`). So a new workspace cannot create an agent, read a website or search its knowledge until an owner pastes an Anthropic or OpenAI key into Settings → Models. Agent creation blocks on it (PR #214).

We sell to enterprises and agencies on three plans (ADR-085: Starter $200, Business $400, Agency $600 a month). Their buyers do not hold provider accounts, and asking for one is the first place a trial stalls. The owner's ruling turns models into part of the plan: the customer picks a model, Wakeelk pays the provider.

What already exists and is reused:

- The registry (`models.json`) with prices per model, and `costMicroUsd` per call.
- `usage_events`: one row per model call with `mode` (live, emulator, eval), cost and `keySource`.
- ADR-085 quotas: `turnsPerMonth` per plan, counted once per accepted live message (`quota_turns`); emulator and eval traffic never count.
- The registry's `fallback` chain, retries with backoff, and the silent-stream watchdog.

## 2. Options

| | Option | For | Against |
|---|---|---|---|
| A | Keep BYOK, add platform keys as an opt-in per plan | Smallest change | Contradicts the ruling; the trial still stalls on a key |
| B | **Platform keys always; the plan decides which models; workspace keys only for providers the platform does not offer** | Matches the ruling; no setup step; cost is ours and visible per workspace | We carry the provider bill and the noisy-neighbour risk, so plans must gate expensive models and usage needs limits |
| C | A model gateway product (LiteLLM, Portkey) in front of every call | Mature routing and budgets | A new service and licence review for what the existing client already does; can come later behind the same port |

**Recommendation: B.**

## 3. Decision

### 3.1 Where keys live

Platform keys are deployment configuration: environment variables read once at boot through `packages/config` (`platformModelEnv`), each marked `secret: true` so config dumps redact them. On Railway they are service variables; a secret manager can feed the same variables later without code changes.

| Variable | Provider |
|---|---|
| `PLATFORM_ANTHROPIC_API_KEY` | anthropic |
| `PLATFORM_OPENAI_API_KEY` | openai (chat and embeddings) |
| `PLATFORM_GOOGLE_API_KEY` | google |
| `PLATFORM_COHERE_API_KEY` | cohere |
| `PLATFORM_TEI_BASE_URL`, `PLATFORM_TEI_API_KEY` (optional) | tei (the reranker) |

Rules from CLAUDE.md §9 hold unchanged: a platform key is never logged, traced, returned by any route, written to `usage_events`, or put in a prompt. The Back Office and the Studio see only **which providers are configured** (a boolean per provider).

### 3.2 Which key a call uses

`credential(workspaceId, provider)` becomes:

1. The platform key for the provider, when one is configured.
2. Otherwise the workspace's own key, when it stored one. This keeps self-hosted and `openai-compatible` endpoints that an enterprise runs itself working. Workspace keys for a provider the platform offers are **ignored in routing**.
3. Otherwise `model_unavailable_platform` (new code): "This model is not available right now. Pick another model, or contact support." It is the operator's failure, not the customer's, so the fix never says "add a key".

The `workspace_secrets` rows stay. A later, explicit enterprise option ("use our own provider contract", off by default, switched on only from the Back Office) can put step 2 first for a workspace. It is not built now.

### 3.3 Which models each plan offers

Each registry entry gets a `tier`: `standard`, `advanced` or `premium`, set from its price. Each plan's capabilities get `modelTier`, the highest tier it may use.

| Tier | Models (registry today) | Starter | Business | Agency |
|---|---|---|---|---|
| standard | claude-haiku-5-5, gpt-6-luna, gpt-6.1-terra, gpt-4.1-mini | yes | yes | yes |
| advanced | claude-sonnet-5-5, gpt-6.1-sol, gpt-4.1 | no | yes | yes |
| premium | claude-opus-5-5 | no | no | yes |

Embedding and rerank models are always `standard`: knowledge must work on every plan. A workspace on no catalogued plan (pilots, legacy, `enforced: false` in ADR-085) may use every model, as it may exceed every limit today.

The plan is checked where a model is chosen, and again where it is used:

- `PUT model-defaults` and saving an agent refuse a model above the plan (`model_not_in_plan`, field error).
- Every model call checks the requested model through a new port, `allowsModel(workspaceId, modelId)`. The check covers the requested model only. The registry's fallbacks are the platform's own failover and may run whatever tier they name.
- `GET /models` returns, per model, `available` (platform key configured, or the workspace's own key for the provider) and `inPlan`. The Studio shows models outside the plan as locked with the plan that unlocks them, never as "add a key". `keySet` stays in the response with the same value as `available`, so existing callers keep working, and is removed when nothing reads it.

### 3.4 Metering and quotas

- **Live traffic** is already capped by `turnsPerMonth` (ADR-085). One turn may call the model many times, and those calls do not add to the turn count.
- **Every call** keeps writing `usage_events` with its cost and `keySource: "platform"`. That is the per-workspace cost ledger for the Back Office and for margins.
- **Emulator and eval traffic** is never billed, counted or rate-limited as live conversations (CLAUDE.md §9). It costs us money on platform keys, so the next phase adds a separate **test-traffic allowance**: a daily cost ceiling per workspace for `mode ≠ live`, with its own code (`test_allowance_exceeded`) and copy that names it as test traffic. Not built in this ADR's first PR. Until then the cost is visible per workspace in `usage_events`.

### 3.5 Rate limits and failover

- Provider failover already exists (registry `fallback`, retries with backoff). With platform keys every provider in a chain has a key, so cross-provider fallback now always works.
- One platform key is shared by every tenant, so one busy workspace can use up the provider's rate limit for all. The next phase adds a per-workspace concurrency gate on platform calls (Redis token bucket keyed by workspace and provider, sized from the plan's `concurrentRuns`, default 5). A provider's `rate_limited` answer is already retried and then falls back.

## 4. Phases

| # | Work | PR |
|---|---|---|
| 1 | This ADR | own PR |
| 2 | `platformModelEnv`; platform-first `credential()`; `tier` in the registry; `modelTier` in plan capabilities (contracts and migration 0030); `allowsModel` port and checks; `available` and `inPlan` on `GET /models`; Studio Settings → Models becomes a picker with no key fields; agent creation no longer blocks on keys | stacked on 1 |
| 3 | Back Office: per-provider "configured" status and per-workspace platform cost by month | follow-up |
| 4 | Test-traffic allowance and the per-workspace concurrency gate on platform calls | follow-up |

## 5. Consequences

- A new workspace can create an agent, read its website and search its knowledge with no setup step.
- Wakeelk pays every provider bill. Margins depend on tier gating and turn quotas, and on phase 4 for test traffic. A Starter workspace that runs 10 000 turns a month on `gpt-6.1-terra`, at about 6 000 input and 600 output tokens per turn with no cache, costs about $90. Opus on the same traffic would cost about $360, which is why premium stays on Agency.
- Deployments must set the platform variables. A provider with no variable simply has no available models, and the Studio says so.
- Settings → Models loses the key form. The `/model-keys` routes stay for the enterprise option and existing data, but the Studio no longer links to them.
- Architecture §7 ("BYOK") is superseded for the default path. The text there is updated when this ADR is accepted.
