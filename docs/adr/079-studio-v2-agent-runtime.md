# ADR-079 — Studio v2: an agent builder on a LangGraph runtime

Status: **proposed** (2026-12-10). Needs Eyad's decision on the three questions in §7 before any code.

Evidence and references: [Studio v2 research](../research/studio-v2-agent-builder.md).

## Context

On 2026-12-10 Eyad asked to rebuild the Studio from scratch "our way, not Botpress's": a person with no agent background writes a prompt, adds a knowledge base that gets embedded, and gets a complete agent with sub-agents and tools, shown as a graph, with smooth, simple logs. The agents should be built the way his own agents are built (Mosaed in Qodo on LangGraph.js; BiBo on LangGraph Python; Mobde3), on LangChain / LangGraph.

This reverses two earlier positions: the 2026-11-17 note that "LangChain/LangGraph were rejected; we keep our own engine", and the Botpress-shaped authoring model of architecture §3–§6 (workflows, nodes, cards, Autonomous Node with the `:::say/:::run/:::exit` text protocol). Production data supports the reversal: about 250 wasted model hops in three days came from protocol and generated-code errors, which native tool calling removes.

## Decision (proposed)

### 1. Runtime: LangGraph.js inside the existing TypeScript platform

- New package `packages/agents` builds a compiled graph from an `AgentSpec` with `createAgent` (`langchain` JS) and `@langchain/langgraph`. The worker runs it for Bridge, demo, playground and eval traffic, exactly where the engine runs today.
- **Main agent** = `createAgent({ model, tools, systemPrompt, middleware, checkpointer })`. **Sub-agents** = their own `createAgent`, exposed to the main agent as a `task`-style tool (isolated context, only the final answer returns), the Deep Agents pattern without the filesystem harness.
- **Fixed workflows** where the path is known (BiBo pattern): a spec may declare a `pipeline` (ordered steps with conditional skips) instead of an agent loop. No card canvas.
- **Middleware stack** (built-in where it exists, ours where not): tenant context; history trimming that never splits a tool call (Mosaed `trimHistory`); old tool results shortened; model fallback; tool retry for idempotent tools only; model and tool call limits with an honest stop message; human approval (`interrupt`) for write tools; PII redaction for traces; auto-retrieval before the model when the spec asks for it.
- **Checkpointer**: Postgres, in our database, one thread per conversation, under RLS (checkpoint tables get `workspace_id` and the standard policy, accessed through `withWorkspace`). Durability `sync` when a write tool is in the step, `async` otherwise.
- **Tools** (all declared on the spec, none implicit): `search_<knowledge base>` (existing retrieval), `table_<name>` read/write (existing tables), `http_<name>` through `apps/egress`, MCP servers through egress, `run_code` in `apps/sandbox` (optional tool, no longer the action format), `handoff`. Results are compact, capped, errors come back as values with a `next` hint; write tools get an idempotency key `<thread>:<toolCallId>`; every call is a trace span.
- **Streaming**: tokens, node status and tool status go to the playground and the Bridge SSE stream from LangGraph stream events.

Unchanged: tenancy, RLS, auth, Bridge API and webhooks, sandbox, egress, parser, retrieval, tables, usage, billing, evals storage, design tokens.

### 2. Contract: `AgentSpec` (zod, `packages/contracts/src/agent-spec.ts`)

One JSON document per bot version, revisioned and published exactly like today's definitions:

```
AgentSpec {
  name, language, persona
  instructions            // the main prompt, plus optional playbooks chosen by rule
  model { id, fallback[], reasoning, temperature? }
  knowledge[]             // knowledge base ids, auto-retrieve on/off, top-k
  tools[]                 // kind: knowledge | table | http | mcp | code | handoff; approval: none | ask
  subagents[]             // name, description (when to use), instructions, model?, tools[], knowledge[]
  pipeline?               // fixed steps for known paths
  limits { modelSteps, toolCalls, turnSeconds }
  replies { blocks: cards | numbers | choices }   // rich reply blocks rendered by code
  starters[], tests[]     // starter questions and eval cases the Architect proposes
}
```

The graph view, the playground and the runtime all read this one document.

### 3. Studio v2 (replaces the canvas Studio)

- **Create**: one prompt box plus file drop. A built-in *Architect* agent (itself an `AgentSpec`, run by the same runtime) drafts the spec, explains what it made, and asks at most two questions. The knowledge upload starts at once (parse → chunk → embed, live progress).
- **Agent page** tabs: **Build** (chat with the Architect on the left, the agent graph in the middle, inspector on the right), **Knowledge**, **Tools** (built-ins, HTTP, MCP, approvals), **Test** (playground with the graph lighting up live), **Runs** (timeline logs), **Evals**, **Publish & connect** (Bridge keys, demo link, embed).
- **Design**: the current system (ADR-065 dark rail, turquoise action, Plus Jakarta Sans / IBM Plex Sans Arabic, tokens, motion tokens) and the colour-coded node kinds from the 2026-11-13 ruling: agent, sub-agent, tool, knowledge, approval. RTL and Arabic first. Every screen has empty, loading, error and RTL states and goes through the screenshot loop.

## Options considered

| Option | For | Against |
|---|---|---|
| **A. LangGraph.js in the TS monorepo (proposed)** | Same language as api/worker/contracts; Mosaed proves the pattern on our stack; keeps RLS, Bridge, sandbox, retrieval in-process; one deploy | We own the multi-tenant glue (checkpointer under RLS, per-tenant tool binding) |
| B. Python LangGraph service (BiBo / odoo-intelligence style) | Python ecosystem is the most complete | Two languages for one runtime; retrieval, tables, sandbox, traces reached over HTTP; contracts duplicated in Pydantic |
| C. Keep our engine, borrow concepts | No dependency | What Eyad asked to move away from; keeps the text protocol and its wasted hops |
| D. Use LangSmith Agent Builder / Platform | Fastest | Hosted, not multi-tenant for our customers, no Arabic retrieval control, not our product |

## Consequences

- Architecture §3–§6, the workflow/card contracts, ADRs 002, 006, 055, 062–073 (protocol-specific parts) and design system §5.1–§5.3 are superseded for v2 bots once accepted. Their infrastructure parts stay.
- Old Studio screens and the card/node engine are removed after the migration in §6, not before.
- New dependencies (`langchain`, `@langchain/core`, `@langchain/langgraph`, `@langchain/langgraph-checkpoint-postgres`, provider packages); licences checked with `pnpm licences`; APIs read from the installed versions, not from memory.
- Tests: scripted fake model for the graph (approval, decline, limits, trimming, sub-agent isolation, idempotent writes), two-tenant tests on checkpoint tables, Arabic fixtures, and the existing gate style (before/after on real conversations) for quality and latency.

## 6. Build order (each a PR)

1. Contracts: `AgentSpec`, run events, migrations for checkpoint tables under RLS.
2. `packages/agents`: spec → graph, middleware stack, tools adapters, fake-model tests.
3. Worker and Bridge wiring: v2 bots run on the new runtime; v1 bots keep the old engine.
4. Studio v2 shell + Create flow with the Architect + Knowledge upload.
5. Build tab: graph view and inspector from the spec.
6. Test tab: streaming playground with live node status.
7. Runs tab: timeline logs from trace spans.
8. Tools (HTTP, MCP, approvals), Evals, Publish & connect.
9. Migrate the Engosoft bot (Majed) to a v2 spec; pass the 31-case acceptance and the eYouth comparison on speed and accuracy; then delete the old Studio and engine.

## 7. Questions for Eyad

1. **Runtime language**: LangGraph.js inside the TypeScript monorepo (recommended), or a separate Python LangGraph service?
2. **The live Engosoft bot**: keep the old engine running only for it until its v2 version passes the acceptance suite, then delete (recommended); or delete the old engine now and accept downtime for that bot?
3. **Fixed flows**: drop the card canvas completely and express known paths as generated `pipeline` steps inside the spec (recommended), or keep a small flow editor for power users?
