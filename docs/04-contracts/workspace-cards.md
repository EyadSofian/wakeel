# Workspace cards (ADR-117)

A workspace card version stores a display label, an existing HTTP tool or one pinned MCP tool, a declared JSON output schema, and the scalar input names the builder configures. It carries only named secret references. HTTP methods other than GET and all MCP cards require the existing agent approval flow. The same version can be added to multiple agents. Each agent stores an explicit tool with the published version and its configured values. The values are applied after model input and have precedence. Callers can choose a local tool name.

Owners, admins and builders use `bot.update` to test and attach, and `bot.publish` to publish. This is Eyad's approval on 2026-12-17. Viewers use `bot.read` to browse. The existing `secret.write` permission applies when an admin configures a credential in Variables → Secrets. That existing UI stores separate draft and production values per agent. An authenticated live GET test or MCP discovery uses the current agent's configured draft secret. On a new agent, an admin can declare and set the reference using the existing HTTP/MCP tool configuration before testing. A card definition never carries the credential into another agent.

| Operation | Path below `/v1/workspaces/{workspaceId}` | Request and outcome |
|---|---|---|
| List | `GET /workspace-cards?after={id}&limit={n}` | Latest published version of each visible card ordered by ID, with `data` and an optional next-page ID in `next` |
| Read | `GET /workspace-cards/{id}/{version}` | Exact published version, or 404 |
| Test | `POST /workspace-cards/test` | Validate a definition, synthetic input and synthetic output. Returns `{passed: true}` without a tool call |
| Test live | `POST /bots/{botId}/agent/workspace-cards/live-test` | Validate a read-only HTTP definition and synthetic inputs, perform GET through egress and return `{passed: true}` if the response matches its declared schema |
| Publish | `POST /workspace-cards` | Revalidates a fixture against the exact definition published. Optional `previous` identifies the version to supersede. Creates an immutable version, or returns 409 for a stale version or duplicate tool name |

Published definitions are append-only. The publish transaction records its audit entry and stores only the definition. Test samples and live response bodies are excluded from the catalog. Tool output is validated before it reaches the model. HTTP cards validate the response body and MCP cards validate structured content when present or the text result otherwise. Runs carry the card label and version with the existing duration and status. Provider cost does not exist for generic tool calls, so the Studio marks it unavailable.

Agent import lists a workspace card as a scoped reference. Add a card from the destination library after import.
