# Studio v2 research: an agent builder on LangChain / LangGraph

Date: 2026-12-10. Asked by Eyad: rebuild the Studio from scratch, in our own way (not Botpress's), so that a person with no agent background can write a prompt, drop in a knowledge base, and get a complete working agent with sub-agents and tools, see it as a graph, and read its runs as clean logs. This file records what was read and what it teaches. The decision is proposed in [ADR-079](../adr/079-studio-v2-agent-runtime.md).

## 1. What Wakeel is today (main at `c1ed2c2a`, PR #206)

**Studio** (`apps/studio`, 92 TSX files, ~28k lines). Screens: workspace home, bot canvas (React Flow, node library, inspector, code drawer, emulator, trace playback, issues, command palette), knowledge, tables, variables and secrets, versions and compare, connections (Bridge), conversations, evals, model settings, workspace settings, auth.

**Authoring model**: a Botpress-shaped workflow graph. Node types `start / entry / standard / autonomous / exit / end / trigger / error_handler / note`; standard nodes hold cards (`say, capture, branch, ai_branch, set_variable, code, kb_search, table, call_workflow, ai_generate, ai_extract, handoff, end`). The builder is expected to understand nodes, cards, variables and scopes before anything works.

**Agent layer**: the Autonomous Node (`packages/autonomy`, ~2.9k lines). The model writes a text protocol (`:::say`, `:::run` JavaScript, `:::exit`); a streaming parser validates it; the code runs in the QuickJS sandbox and calls declared tools. Supporting work: auto-search before the model (ADR-055), adaptive reasoning effort (065), a fast model for small talk (068, 073), recovery for format drift (063, 069, 071).

**Production evidence** (skill map, Engosoft bot, 3 days to 2026-12-01): 1-hop turns p50 3.1 s, 2-hop 13.9 s; 183 `run_error` and 68 `protocol_error` iterations against 561 exits (about 250 wasted model hops); `kb.search` p50 5–7 s with about half of reranks failing. A large share of the wasted hops comes from the text protocol and generated code, not from the model's reasoning.

**What is worth keeping regardless of the rebuild** (infrastructure, not the authoring model): multi-tenancy with forced RLS and `withWorkspace`; the Bridge API, signed webhooks, outbox and SSE; the sandbox and egress services; Arabic normalisation, parsing (Docling), chunking, hybrid search and golden sets; tables; trace spans, usage metering and evals; auth (better-auth), billing.

## 2. Eyad's own agents (the reference for "how we work")

### 2.1 Mosaed — Qodo Agent (`EyadSofian/Qodo`, `server/agent/`, LangGraph.js 1.7, ~4.4k lines)

The closest match to what Wakeel's runtime should become.

- **Graph**: `START → agent → (no tool calls) END | (reads) tools → agent | (any write) approve → tools | (budget spent) stop → END`. `tools` is LangGraph's `ToolNode`, run in parallel. `approve` calls `interrupt()`; resume is `Command({ resume: { approved } })` on the same thread.
- **State**: `MessagesAnnotation` plus a `steps` counter. 12 model steps per request. `PostgresSaver` checkpointer, thread per conversation.
- **Context hygiene**: history cut to 40 messages, always starting at a human message so a tool call is never split from its result; tool results from earlier turns shortened to 1,500 characters ("call the tool again if you need more"); current results capped at 24,000 characters with a hint to narrow the query.
- **Tools**: one definition list (name, description, schema, `run`, `write`), bound per request **as the person asking**, so every permission check is in code, never in the prompt. Errors come back as values with a `next` hint naming the fallback tool. Every call logged with name, ms, size and error. Write tools get an idempotency key `qodo-agent:<thread>:<toolCallId>`.
- **Prompt**: stable rules first (cacheable), per-person facts last; a lookup table "question → tool"; "facts come from tools, never from memory"; untrusted content is data.
- **Rich replies**: a fenced `qodo` JSON block becomes number cards, progress bars and comparisons in the UI; an invalid block is dropped and the text still arrives.
- **Quality**: a scripted-model test suite (approval, decline, budget, trimming); a production audit that calls every read tool and endpoint and reports ok / empty / error / slow; a 40-question production eval across roles in which every number is checked against the dashboard tool for the same period.
- **Playbooks**: per-department guidance chosen from the person's role (engineering, sales, social, creative, …).

### 2.2 BiBo productivity AI (`tracking/video-first-integration/apps/ai`, Python, LangGraph 1.2)

- A **fixed pipeline, not an agent loop**: `load → label → score → (enough data?) write → save`. Conditional edges skip the model when there is nothing to write. `RetryPolicy(max_attempts=2)` on the model nodes.
- **Numbers come from code** (`facts.py`, `scoring.py`); the model only labels and writes words, behind strict Pydantic schemas, and must cite evidence ids; code computes minutes from the cited items.
- **Role skills**: one compact playbook per job family is sent, not all of them.
- **Post-filters** on model output (drop "blame" readings the business ruled out).
- **MCP server** with hashed per-business keys and an audit row per call carrying the user's message.

### 2.3 Mobde3 / Social Pulse (`media genrator/Engosoft-Social-Pulse`)

- Structured outputs with zod schemas for every model result; source material passed as data, "do not invent dates, prices, instructors".
- Retrieval of visual references before the model call; provider adapter that switches model only on errors where a retry cannot double-pay.
- Its own MCP server so Mosaed's gateway can read it.

### 2.4 What the four projects agree on

1. Use a **fixed workflow when the path is known**, an agent loop only where the next step depends on what was found.
2. **Native tool calling** with schemas, parallel calls, errors as values with fallbacks; no text protocol.
3. **Permissions and approvals live in code** (tool binding per user, `interrupt()` before writes, idempotency keys).
4. **Facts and numbers come from tools and code**; the model writes words and cites.
5. **Small, cacheable context**: stable prompt first, trimmed history, shortened old results, one role playbook.
6. **Stream words and tool status** to the user; log every tool call; audit and eval on real data.

## 3. LangChain / LangGraph today (official docs, read 2026-12-10)

- **`createAgent`** (`langchain` JS): `createAgent({ model, tools, systemPrompt, responseFormat, middleware, checkpointer, contextSchema })` returns a compiled LangGraph graph: a model calling tools in a loop. `model` may be `"provider:model-id"`. Per-run `context` reaches tools through `runtime.context` (our workspace, user and conversation ids).
- **Built-in middleware** (JS): tool retry, model retry, model fallback, model refusal, summarization (`trigger`, `keep`), human-in-the-loop (`interruptOn: { tool: { allowedDecisions: ["approve","edit","reject"] } }`, needs a checkpointer), model call limit, tool call limit, PII (`redact | mask | hash | block`), to-do list, LLM tool selector, provider tool search, context editing (clear old tool uses), tool emulator, filesystem, sub-agent. Custom middleware via `createMiddleware({ name, stateSchema, beforeModel, afterModel, wrapModelCall, wrapToolCall })`.
- **Sub-agents**: the Deep Agents pattern (`deepagents` JS, `createDeepAgent`) gives the main agent a `task` tool that delegates to a named sub-agent (`name, description, systemPrompt, tools, model?`) with **its own isolated context**; only the sub-agent's final answer returns. The same can be built directly with `createAgent` per sub-agent wrapped as a tool.
- **Durability**: checkpointers (`MemorySaver`, Postgres), `thread_id`, durability modes `exit | async | sync`, `interrupt()` / `Command({ resume })`, and the re-execution trap (code before `interrupt()` runs again on resume, so writes need idempotency keys).
- **Streaming for UIs**: stream modes `updates, values, messages, custom, tasks, checkpoints, debug`; the newer event streaming; the React hook `useStream` (`@langchain/react`) exposes `messages`, `values`, and `subgraphs` with per-node status `pending | running | complete | error` — exactly what a live graph view needs.
- **LangSmith Agent Builder** (GA 2026-01-13, now listed as "Fleet"): the user describes the goal in plain language; the builder writes detailed instructions, picks tools, adds sub-agents when needed, asks before sensitive actions, learns from corrections through memory, extends through remote MCP servers, and exposes the agent by API or as a sub-agent. It is explicitly "not a workflow builder". This is the product shape Eyad described, and the gap Wakeel can fill for Arabic, multi-tenant, channel-owning teams.

Licences: `langchain`, `@langchain/core`, `@langchain/langgraph`, `@langchain/langgraph-checkpoint-postgres`, `deepagents` are MIT (to confirm with `pnpm licences` when added). LangSmith is a hosted product; we do not depend on it. Studio v2 is our own UI.

## 4. What this means for Studio v2

The Studio stops being a flow-chart editor. It becomes an **agent builder** with four ideas:

1. **Describe → generate.** One prompt (and optionally files) goes to a built-in *Architect* agent that returns an `AgentSpec`: instructions, sub-agents, tools, knowledge bindings, approval rules, starter questions and test cases. The person edits the result, never a blank canvas.
2. **See the agent as a graph, generated from the spec.** Main agent → sub-agents → tools and knowledge, colour-coded by kind (design direction from ADR-065 and the Studio visual ruling). The graph is a view of the spec, not a second source of truth.
3. **Run it and watch it think.** The playground streams the reply and lights up each node as it runs (`subgraphs` statuses), with tool calls, timings and tokens beside it.
4. **Logs that read like a story.** Every turn is a timeline: user message → model step → tool calls (parallel bars) → sub-agent → reply, with ms, tokens, cache hits, errors with their fix. Filter by error, slow, tool, sub-agent.

Knowledge stays first-class: drop files, watch parse → chunk → embed progress live, test a search, attach the base to the agent or to a sub-agent. Retrieval keeps the existing Arabic pipeline; it becomes a tool (`search_<kb>`) plus optional auto-retrieval middleware.
