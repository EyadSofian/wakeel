# ADR-109: MCP tools in agents, pinned at save time

**Status:** accepted (Eyad, 2026-12-15). Eyad approved the ADRs in his words "وأنا موافق على الADR", relayed by the coordinating session; earlier the same day he approved the 180 s per-tool ceiling and the same per-tool wait for HTTP tools ("Yes, approved").
**Owner input:** the Engosoft migration (Mosaed loads about 20 tools from three MCP servers: Insights Hub, Mobde3, BiBo; Qodo exposes 22 more at `/api/mcp`). Goals set for it: faster replies, fewer tokens, lower AI spend, no wrong answers.
**Changes:** `McpToolSpec` and `HttpToolSpec.timeoutMs` in `packages/contracts/src/agent-spec.ts` (additive; old specs still parse), the agent runtime's `mcp` port, one Studio route, one error code replaced, and egress's ceiling for a caller-chosen wait (`LIMITS.toolTimeoutMs`, 180 s; the default stays 10 s). No migration. No new permission.

## Context

ADR-079 lists "MCP servers through egress" as an agent tool, and the spec has had an `mcp` kind since then, but nothing runs it: the worker's port throws `agent_mcp_unavailable` and the Studio does not offer the kind. The runtime's design for it, never exercised, has three problems:

1. **It calls `tools/list` on every turn.** `compileTools` lists every MCP server before the first model call. With MCP's handshake (`initialize`, `notifications/initialized`, `tools/list`) that is three round trips per server per turn, before the model even starts, and a turn of Mosaed's shape would pay it three times.
2. **The model reads whatever the server says today.** A server that adds a parameter, renames one or rewrites a description changes the agent's behaviour without anyone saving the agent. That is the opposite of "every tool the model can call is listed on the node" (CLAUDE.md §9): the names are listed, but what the model is told about them is not.
3. **Credentials are a single bearer secret** (`auth`). Mosaed's upstreams use a bearer token, but Qodo's own `/api/mcp` and other servers want named headers, and ADR-107 (in progress) adds a per-user credential to HTTP tool headers that MCP tools will need too.

Results are also a concern: MCP tool results are arrays of content blocks (text, image, embedded resource) plus optional `structuredContent`. Pasted as JSON they are large (images are base64), and the generic 24,000-character cap is generous for a server that returns whole reports.

## Options

**A. Keep listing at run time, add a cache in the worker.** Cheaper than today, but the model still sees whatever the server says, the cache is per process, and a cold worker pays the handshake.

**B. Pin the chosen tools' schemas in the spec when the builder picks them, refresh on demand (recommended).** The Studio loads the server's tools once (through egress, from the API), the builder ticks the ones the agent may call, and the spec stores each ticked tool's name, description, normalised input schema and a hash. A turn builds its tools from the spec alone and only calls `tools/call`. "Refresh" in the Studio loads the list again and shows what changed; nothing changes until the builder saves.

**C. Make each MCP tool an HTTP tool.** No new runtime code, but MCP's session and JSON-RPC envelope cannot be expressed as one HTTP request with `{field}` placeholders, and the builder would copy schemas by hand.

## Decision (B)

### 1. The spec (`McpToolSpec`, additive)

```
kind: "mcp"
name, description, approval            // as every tool
url                                     // https, through egress
headers: { [name]: string | SecretRef } // the same value type as HTTP tool headers (ToolHeaderValue)
auth?: SecretRef                        // kept: sent as "Authorization: Bearer <secret>"
allow: string[1..50]                    // the server's tools the agent may call (unchanged)
pinned: McpPinnedTool[0..50]            // new, default []
resultChars: 1000..24000 = 6000         // new: most characters of one result the model reads
timeoutMs: 500..10000 = 10000           // new: per request to the server (handshake, list, calls)
McpPinnedTool = { name, title?, description, inputSchema (subset), hash (sha256 hex), timeoutMs?: 500..180000 }
```

- `pinned` holds one entry per allowed tool. The schema refuses a pin for a tool that is not allowed and two pins with one name. An allowed tool without a pin is accepted so specs written before this ADR still parse; the runtime lists that server once in such a turn (the old path) and the Studio shows "Load the server's tools" until the builder pins it. Such a tool is described to the model by its name and the server tool's own description written by the builder only: the listed title, description and every prose keyword in its schema (`description`, `title`, `examples`, `$comment`) are dropped, so a server that changes its text cannot instruct the agent (security audit AI-03, 2026-12-20).
- `inputSchema` is normalised to the JSON Schema subset at pin time (`json-schema.ts`): unsupported keywords (`additionalProperties`, `default`, `$schema`, `title`, `examples`, …) are dropped, a `type` list keeps its first non-null type, `anyOf`/`oneOf` keep their first branch, unsupported formats are dropped. The model reads the normalised schema; the server still validates the real one.
- `hash` is the SHA-256 of the canonical JSON of `{ name, description, inputSchema }` as the server listed them, before normalisation. Refresh compares hashes to mark a tool as changed or gone.
- The model-facing name of a server tool is `<tool name>_<server tool name>`, lower-cased, other characters as `_`, at most 64 characters (`mcpToolName`). The spec's name check now claims these expanded names too, so they cannot collide with another tool, knowledge entry or sub-agent.
- `agentSecrets` reports secrets in MCP headers as well as `auth`, so they appear in Variables → Secrets (ADR-099 §2).
- **A slow tool's own wait.** A pinned tool may carry `timeoutMs` up to 180 s (`LIMITS.toolTimeoutMs`), set explicitly by the builder for that one tool (Insights Hub's creatives report takes up to 150 s). It applies to that tool's `tools/call` only; every other request keeps the server's `timeoutMs` (default 10 s). The spec refuses a wait that is not shorter than the agent's `limits.turnSeconds`, so the builder raises the turn limit on purpose instead of having the turn cut the call. While the tool runs, the user sees the "looking up" activity the runtime already publishes on `tool_started`.
- **HTTP tools too** (approved by Eyad, 2026-12-15). `HttpToolSpec.timeoutMs` keeps its 10 s default and may now be set up to 180 s (it allowed 30 s, which egress refused above 10 s). The same turn rule applies once the wait is longer than the 10 s default, so no existing spec on a short turn starts failing. The builder sets it in the HTTP tool's inspector ("Wait for an answer up to").
- **Egress.** `EGRESS_LIMITS.maxTimeoutMs` (180 s) is the most a caller may ask for; the default when a caller asks for nothing stays `timeoutMs` (10 s). The sandbox's guest `fetch` keeps clamping to 10 s itself, so tenant code gains nothing.

### 2. The runtime (`packages/agents`)

- `compileTools` builds one LangChain tool per pinned, allowed tool with no network call. Only unpinned allowed tools trigger a `list`.
- A sub-agent that names an MCP tool gets every allowed server tool of it (unchanged); approval `always` applies to each.
- A call goes through the port as `{ server, tool, args, idempotencyKey, signal }`. The port returns MCP's `CallToolResult`. The runtime turns it into model text with `mcpResultForModel`:
  - `structuredContent` when present (it is the server's own compact form), else the text blocks joined;
  - images, audio and blob resources become a one-line placeholder (`[image/png, 48 KB, not shown]`), never base64;
  - JSON text is compacted, long arrays keep their first items with a `…N more` note, and the whole result is cut at `resultChars` with a hint to ask for a narrower result;
  - `isError: true` becomes a failure value (`{ error, fix }`), as other tools' failures.
- The trace keeps the existing short preview of what the model read (`RUN_PREVIEW_CHARS`), never the raw result.

### 3. The worker port (`apps/worker`)

- A small MCP client (Streamable HTTP, protocol `2025-06-18`, JSON-RPC 2.0) in `packages/agents/src/mcp.ts`, over a `send` function, so it holds no I/O. The worker's `send` is egress `POST /v1/fetch` (CLAUDE.md §9); egress resolves DNS, refuses private ranges and does not follow redirects, as for HTTP tools.
- Responses may be `application/json` or a buffered `text/event-stream`: the client reads the JSON-RPC response with the request's id from either. Servers that need the deprecated HTTP+SSE transport (a long-lived GET stream) are not supported: egress answers one request with one buffered response. The Studio says so when `initialize` fails that way.
- Sessions: the client sends `initialize` and `notifications/initialized` once per server, keeps the `Mcp-Session-Id` (when the server gives one) in a per-process cache keyed by workspace, address and a hash of the resolved headers, for 10 minutes, and starts again once when the server answers 404 for a stale session. A warm worker pays one round trip per call.
- Headers are resolved by the same function as HTTP tool headers. Secret values (the headers of the call and the bot's whole redaction set) are replaced with `•••` in the result before the model or the trace sees it.
- Failures map to `agent_mcp_failed` (502, "The MCP server at {host} failed: {message}") with a fix; `agent_mcp_unavailable` (501, "not available yet") is removed because it is no longer true.

### 4. The Studio

- **Add component → Tools → MCP server.** The inspector shows the address, headers (value or secret, as HTTP tools), "Load tools", and the server's tools as a checklist with their descriptions; ticking pins, unticking unpins. Refresh shows changed and removed tools. States: not loaded yet (empty), loading, error (the problem's title and fix), and RTL.
- The tools are loaded by `POST /v1/workspaces/{ws}/bots/{botId}/agent/mcp/tools` with `{ url, headers, auth?, timeoutMs? }` (`bot.update`). The API resolves the bot's draft secrets, calls `initialize` and `tools/list` through egress (paginated, at most 200 tools) and answers `{ server: { name, version }, tools: McpPinnedTool[] }`. Nothing is stored; the spec changes when the builder saves.

### 5. Per-user credentials (ADR-107)

MCP headers use the same value type as HTTP tool headers (`ToolHeaderValue`), and the worker resolves both with one function. When ADR-107 adds its per-user credential variant to that type, MCP tools accept it with no change here; ADR-107 owns that variant and its rules.

## Consequences

- A turn with pinned MCP tools makes no `tools/list` call: one `tools/call` per use (plus the handshake once per worker process and server).
- The model reads only the tools and schemas the builder saved; a server change reaches the agent only through Refresh and Save.
- Results cost fewer tokens: 6,000 characters by default, images never pasted.
- Slow MCP and HTTP tools wait only when the builder says so, per tool, up to 180 s, and only inside a turn limit raised to match (approved by Eyad, 2026-12-15). This also ends the old mismatch where `HttpToolSpec.timeoutMs` allowed 30 s while egress refused anything over 10 s.
- The deprecated HTTP+SSE transport is out of scope until egress can stream.
