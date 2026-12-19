# ADR-116: Agent cards: a library, a builder and packs

**Status:** accepted by the owner's request (2026-12-17); first slice built.

## Context

Builders add tools to an agent from the Components panel. The owner wants that panel to be a library of ready cards by category (Inbox and CRM, Apps and data, AI and knowledge, Utilities, Voice, Media, Documents), a way for a workspace to make its own cards from an HTTP API, an MCP tool or a little code, packs of related cards, and a door for developers. The Studio should also ask whether to connect a CRM, an ERP or the Inbox.

## Decision

- **A card is a template for a tool of the AgentSpec.** It adds no new way to run anything. A card becomes an `http`, `mcp`, `code`, `crm` or `handoff` tool, so it keeps that kind's isolation (sandbox for code, egress for HTTP and MCP), secrets from Variables, and approval rule. No new execution path, no new permission is granted by a card.
- **The library** (`apps/studio/src/agents/cards/library.ts`) lists cards by category. A card that builds today is *ready*; one that needs a service we do not run yet (all of Voice, Media and Documents, calendar, extract/classify/translate, wait/retry, subflow) is listed as *soon*, so people see what is coming. Ready cards today: sales record, hand over, Chatwoot note and assign, Odoo lookup, Google Sheets lookup through a web app address, payment link (approval on), n8n/Make webhook, validate phone, map fields.
- **A workspace card** is a *manifest* (`packages/contracts/src/agent-card.ts`): name, title (and Arabic), description, category, optional pack, input and output fields, the permissions it discloses, and one tool. The manifest is checked by one schema in the Studio and the API. A card that calls a service must disclose `network`; a code card `runs_code`. Cards are drafts (builders only) or published (every builder in the workspace); a published card gets the next version each time it is saved. Table `agent_cards` (migration 0044, forced RLS).
- **Packs** are a name on a card in this slice, shown with the card. Versioned, reviewable packs shared between workspaces, and a marketplace, are not built.
- **Developers** can import a manifest as JSON (the Developer tab). A TypeScript SDK that bundles code is not built; code cards use the existing sandboxed `code` tool.
- **Suggestions** are a deterministic rule (`suggestions()`), not a model call: no channel connected, no sales record on an agent whose customers write in the Inbox, no connected app or MCP server.

## Not built, on purpose

- Voice (transcribe, generate, send audio, live calls), media, documents and the rest marked *soon*. They need providers, cost and duration limits and a fallback to text (decisions below), and a way for a card to *produce a file* that a send step then delivers.
- Test before publish. The agent's own test chat runs a card's tool; a separate test button on the card is not built.
- Cards that write to the CRM or send messages through the platform must ask for approval by the workspace's policy: the `approval` setting of the tool applies, and the `writes_crm` and `sends_messages` permissions are disclosed, but there is no workspace-wide policy screen yet.

## Decisions still the owner's

1. Speech-to-text and text-to-speech providers, and whether the platform supplies the keys (per the platform-managed model keys rule).
2. A per-turn duration and cost ceiling for voice, and the fallback (reply in text).
3. Whether a pack may be shared between workspaces, and who reviews it.

## Consequences

An agent's tool list stays the only thing that runs. Adding a card is adding a tool, so the existing tests, traces, approvals and audit apply unchanged. The library is data, so more cards are a row and two strings.
