# ADR-120: Connector cards that work, account connections, and cards made from a sentence

**Status:** proposed (2026-12-17). Needs Eyad's written acceptance before code. The connection store, the OAuth callback and the connector runtime are 🔒 (they hold customer credentials and call third parties).

**Owner input:** Eyad, 2026-12-17, paraphrased from Arabic:
- Add many cards, coloured, and all of them working: Odoo, Zoho, Google Sheets, image generation, an HTTP request, and more, like Botpress.
- "In the prompt I can tell the agent to make a tool that does X, or it adds a card to itself, and the bot adapts."

His answers on the question card:
- Do the right thing.
- Connect accounts with a "Connect your account" button (OAuth).
- Image generation from both OpenAI and Google, with the customer choosing.
- Take what is useful from #336 and #337, then close them.

**Changes:**
- ADR-116 "a card adds no new way to run anything": a card may now be a connector action.
- ADR-118: provider marks on connector cards.

**Supersedes:** ADR-117 (PRs #336 and #337, closed after this ADR is opened). Its useful parts are carried over in §6.

## Context

- **ADR-116 cards are templates for HTTP, code, CRM or handoff tools.** The "ready" Odoo and Google Sheets cards point at placeholder addresses (`odoo.example.com/api/search`, a Sheets web app the customer has to write). Odoo has no such endpoint: it speaks JSON-RPC with a database name, a user and an API key. Google Sheets needs OAuth and a request body the model should not be trusted to build. **So those cards do not work for a real customer.**
- **Botpress makes them work with integrations.** A customer installs one from the Hub and configures it once (keys or a setup wizard), and its actions appear as cards. Sources: [card introduction](https://docs.botpress.com/studio/concepts/cards/introduction/), [integrations](https://docs.botpress.com/studio/concepts/integrations/), and [the Hub](https://botpress.com/hub), which lists Google Sheets, Zoho CRM, HubSpot and OpenAI. It does not list Odoo. Calls to any other API are written as JavaScript in Execute Code.
- **What we have to build on:** the egress service (CLAUDE.md §9: every call to a customer-supplied address goes through it), the keyring for secrets, platform-managed model keys (ADR-088), the object store, and tool approvals.

## Decision

### 1. Connections: an account linked once per workspace

- **New table `integration_connections`**, a tenant table with RLS. Each row holds:
  - the provider (`odoo`, `zoho_crm`, `google_sheets`, `openai_image`, `google_image`, …);
  - a display name;
  - the auth kind (`oauth2`, `api_key`, `platform`);
  - the secrets, encrypted with the keyring and never returned, logged or traced;
  - the scopes granted, a status (`connected`, `expired`, `revoked`, `error`) and the last check.
- **OAuth (Zoho, Google)** uses the authorization-code flow with PKCE:
  - `POST /connections/:provider/start` returns the provider's URL with a signed, single-use `state` tied to the workspace and the member.
  - `GET /oauth/callback/:provider` exchanges the code, stores the tokens and closes the window.
  - The worker refreshes access tokens before they expire. A refresh that fails marks the connection `expired`, and the Studio asks to reconnect.
  - Zoho's data centre (`.com`, `.eu`, `.sa`, `.in`, …) is chosen on connect and stored, because its API host differs per centre.
- **Odoo** connects with an API key: the instance URL, the database, the login and the key. "Connect" checks them with one call before saving.
- **Image providers** use the platform's keys (ADR-088), so there is nothing to connect. The workspace picks its default provider, and each card may override it.
- **A Connections page** under Settings lists every connection with its mark, status, scopes, "Reconnect" and "Disconnect". Disconnecting revokes the token at the provider where the API allows it.

### 2. A connector is code we write; a card is one of its actions

- **New package `packages/connectors`.** Each connector declares typed actions: a zod input, a zod output, the permission it discloses (`reads_data`, `writes_data`, `sends_messages`, `costs_money`), and an `approval` default.
- **The first set:**

| Connector | Actions (cards) | Auth |
|---|---|---|
| **HTTP request** | Call an API. The builder sets the method, the URL template, headers (from secrets), the body template and the response fields to keep. The model fills only the declared variables. | Secret variables |
| **Odoo** | Find records (search_read on an allowed model, with fields and a limit), get a record, create, update. The models allowed are set on the connection. | API key |
| **Google Sheets** | Read a range, find rows where a column matches, append a row, update a row. | OAuth (`spreadsheets`) |
| **Zoho CRM** | Search records (Leads, Contacts, Deals, Accounts), get, create, update, add a note. | OAuth (`ZohoCRM.modules.ALL`) |
| **Generate image** | A prompt, a size and a style give an image, which is stored in the object store and can be sent to the customer as an attachment. | Platform: OpenAI gpt-image or Google Imagen |
| **AI tasks** | Extract fields to a schema, classify into the builder's labels, translate, summarise. Each is one model call on the platform keys, with a structured output. | Platform |

- **Every call to a third party goes through `apps/egress`**, with the connection's host allow-listed. Odoo's URL is the customer's, so it is checked like any customer URL, SSRF suite included.
- **A new tool kind `connector`:** `{ connector, action, connectionId, fixed, input }`.
  - `fixed` holds the values the builder pinned: the spreadsheet id, the Odoo model, the column map.
  - `input` lists only what the model may fill.
  - The model never sees or sets a connection, a URL or a credential.
  - `contact_id` and `thread_id` stay bound from the conversation (ADR-115 §5).
- **Writes** (`writes_data`, `sends_messages`, `costs_money`) default to `approval: always`. The builder can lower the approval per card, and the run log records it.
- **Limits:** a timeout per action (10 s, 60 s for images), a response size cap, a per-turn image count and a monthly image budget per workspace. Image cost is metered as usage (ADR-085), never as conversations. Emulator and test runs are not billed (CLAUDE.md §9).

### 3. Cards made from a sentence: the Architect builds them, the builder approves

- In Build, the Architect (ADR-086) understands requests like "add a tool that looks up a course price in our Odoo" or "save every lead to my sheet". It then:
  1. picks the connector action that fits, or drafts an HTTP-request card or a code card when none does;
  2. fills its fixed values from what it can see (the connected accounts, the sheet's columns, the Odoo models);
  3. asks the builder for anything missing;
  4. adds the card to the **draft** agent, shown as a change the builder can accept or undo.
- **The live agent never adds a card to itself.** A running agent that lacks a tool may say so in the trace as a "suggested card", and the builder sees it in Build. It cannot install, connect or call anything it was not given.
  - **Why:** the product thesis principles "nothing implicit" and "the model proposes, the engine validates" (§4).
  - **Why:** an agent that customers talk to must not be able to change its own permissions from a customer's message (prompt injection).
- This is how "the bot adapts" stays safe: the adaptation happens in the draft and goes live on publish, with the usual version and rollback.

### 4. What the cards look like

- **Each connector card carries its provider's mark in the provider's colour**, the way channel marks already do (ADR-112, `--channel-*`): Odoo violet, Zoho red, Google Sheets green, OpenAI ink, Google Imagen blue, HTTP neutral.
- The marks are drawn as recognisable symbols, never copied logos. Their colours live in `tokens.css` as `--brand-mark-<provider>` and are used only on the mark's tile, never as an interface accent (ADR-118 jobs unchanged).
- **The library is a grid of cards grouped by category:** Apps and data, AI, Media, Messages, Utilities. Each card has its mark, title, one line, a "Needs: Odoo connection" line when not connected, and "Connect" inline.

### 5. Kept from ADR-116

- Library cards that still map to existing tool kinds stay: CRM record, handoff, validate, map fields.
- The placeholder Odoo, Sheets and payment cards are replaced by connector actions. Payment links wait for a payments connector.
- Workspace cards (manifests) stay. A manifest may now point at a connector action as well as an HTTP, MCP or code tool.

### 6. Carried over from ADR-117 (#336, #337)

- **Immutable card versions.** An agent pins the version it uses, and upgrading is explicit.
- **"Test" on a card before publishing.** A read action runs for real. A write action runs as a dry run against the fixture, unless the builder confirms a live test.
- **The run timeline shows the card, its version, the connection used (by name), the duration and the status.**
- Voice (ADR-117's Voice Pack) stays out of this ADR. It needs the provider and cost decisions listed in ADR-116.

### 7. Order (one PR each, stacked)

| # | PR | 🔒 |
|---|---|---|
| 46.1 | `integration_connections`, the keyring use, the Connections page, the Odoo API-key connection | yes |
| 46.2 | OAuth start and callback, token refresh in the worker, Google and Zoho connections | yes |
| 46.3 | `packages/connectors`, the `connector` tool kind, the runtime through egress, the run timeline | yes |
| 46.4 | HTTP request and Odoo cards | |
| 46.5 | Google Sheets and Zoho CRM cards | |
| 46.6 | Image generation (OpenAI and Google, the workspace picks), object store, sending as an attachment, metering | |
| 46.7 | AI task cards (extract, classify, translate, summarise) | |
| 46.8 | The coloured library, provider marks, card versions and the Test button | |
| 46.9 | The Architect makes cards from a sentence; "suggested card" in traces | |
| 47.x | Knowledge Lake (its own ADR) | |

## Consequences

- **New risks:** stored OAuth tokens and customer API keys, and outbound writes to customers' systems. Mitigations:
  - the keyring;
  - egress with per-connection hosts;
  - approval on writes;
  - redaction tests;
  - a two-tenant test on every new table;
  - an external review of the OAuth flow before the first paying tenant.
- **Work only Eyad can do:**
  - create the OAuth apps at Google Cloud and the Zoho API console, with the redirect `https://<api host>/oauth/callback/<provider>`;
  - submit the Google app for verification. `spreadsheets` is a sensitive scope, and until verification only test users can connect (up to 100);
  - provide the OpenAI and Google image keys for the platform.
- Odoo works the day 46.4 lands, because it needs no app registration.
- More connectors (HubSpot, Notion, Airtable, Calendly, Gmail) become a file each in `packages/connectors` plus its tests.

## Questions for Eyad

1. Accept the safety rule in §3: the Architect adds cards to the draft, and the live agent can only suggest one?
2. Image budget: a default monthly cap per plan, priced from the providers' current per-image rates. Suggest numbers, or let me propose them in 46.6 with the measured cost.
3. Which Google account and Zoho data centre should own the OAuth apps?
