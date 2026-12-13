# ADR-099: Studio screens for the agent-era backend features

**Status:** accepted (2026-12-13). Eyad wrote "اكمل واعمل ديبلوي". Hiding evals, replay and span traces until they are ported is accepted with it.
**Owner input:** Eyad, 2026-12-13: the Studio shows too few of the product's features; every working backend feature should have a screen.
**Changes:** the rail rows of ADR-089, and the agent behaviour of three ADR-079-era API groups (versions, config vars, export/import). No migration. No new permission.

## Context

ADR-079 rebuilt the Studio around agents and removed the old screens for versions, secrets, conversations, traces and evals. Their APIs stayed, but several still assume a workflow bot:

- `getVersion` parses every version as a `BotDefinition`, so reading, rolling back or restoring an agent version fails (`rollbackTo` also validates workflow references; `restoreVersion` writes `bot_draft_docs`).
- Config var writes require the key in the workflow manifest's `configVars`. Agents have no manifest editor, yet their HTTP tools name secrets (`SecretRef`), and the worker loads values for agents (`loadConfigEnv`). Today an agent's secret cannot be set at all.
- Export reads `assembleDraft`, so it exports the leftover workflow, not the agent.
- Evals snapshot `assembleDraft`, and the runner reads `BotDefinition` evidence. Emulator run-from starts at a workflow node. Span traces (`trace_spans`) are not written for agent turns: an agent turn's trace is its `agent_events`.

The full coverage table is in `docs/design-reviews/p32-4-studio-features.md`.

## Options

**A. Screens only for routes that already work.** Quick, but it leaves out versions and secrets, the two features a builder needs most after Publish.

**B. Fix what agents need, add screens, and hide what is not ported (recommended).** Small backend changes with tests first, a screen for each, and no screen over a path that cannot work.

**C. Port everything, including evals and replay, first.** This is the right end state, but evals alone need a new runner path (agent conversations, agent-event evidence), which is its own task.

## Decision (B)

1. **Versions, agent-aware.**
   - Reading a version returns the stored document as is. Its kind is `agent` or `workflow` (the `AgentSpec` parse decides).
   - Rolling back an agent version moves the live pointer after the same reference check publish runs (`agentReferenceIssues`). Agent conversations follow on their next turn (`followPublishedAgent`).
   - Restoring an agent version writes its spec as the next agent draft revision. The response carries the new `rev`.
   - Workflow bots keep today's behaviour.
2. **Agent secrets.** For an agent, the declared keys are the secret names its spec references (`SecretRef` in HTTP tool headers and auth, and in MCP auth). Every such key is secret (it needs `secret.write`), and its value is write-only, as today. Workflow bots keep manifest declarations. The list endpoint reports declared keys with their source.
3. **Agent export and import.**
   - Export writes `{ format: "wakeel.agent", formatVersion: 1, exportedAt, spec }`.
   - Import accepts it with a `name`. It creates an agent through the same path as Create, and drops knowledge base and table references that do not exist in the target workspace. The import preview lists them before the agent is created.
   - `wakeel.bot` files keep working.
4. **Hidden until ported:** evals, emulator replay and run-from, and the span-trace endpoints. Their routes stay. Porting evals to agents is the next task (the agent spec already carries `tests[]`).
5. **Rail rows** (ADR-089 amended):
   - with an agent open: Knowledge, Tables, Integrations, Conversations, **Versions**, **Settings**;
   - after the divider: **Usage**, Team, Workspaces, Settings.
   - Conversations gains a Conversations/Runs switch. Workspace Settings gains an **Audit log** tab, shown only with `audit.read`.
6. **Usage read API:**
   - `GET /v1/workspaces/:id/usage?days=7|30|90` returns daily totals from `usage_daily`, with live and test traffic kept apart;
   - it runs through `withWorkspace`, so RLS applies;
   - it is tested with two tenants;
   - eval and emulator traffic is never counted as live (CLAUDE.md "Never").

## Consequences

- Rolling back and restoring become possible for agents. Both are audited as today (`bot.rolled_back`, `bot.restored`).
- Agent HTTP tools that name a secret can finally be configured. An agent's Settings page shows which tools use each secret.
- The rail grows by three rows (two only while an agent is open). This is within ADR-089's reference count.
- Evals, replay and span traces stay invisible until a later ADR ports them. The coverage table records that, so the gap is not forgotten.
