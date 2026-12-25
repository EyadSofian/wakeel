# ADR-126: An integrations hub on each agent

**Status:** proposed
**Date:** 2026-12-19
**Owner input:** Eyad, 2026-12-19, paraphrased from Arabic: "Put all the integrations here so we can integrate with them." He sent screenshots of another product's hub: a search box, filter chips, categories down the side, cards that each have a logo, a name, a maker and one line, and a tab for what is already installed. We use that as a concept only. We copy no code, icon, text or layout from it (CLAUDE.md §9).
**Builds on:** ADR-109 (MCP tools), ADR-112 and ADR-114 (channels), ADR-116 (card library), ADR-120 and ADR-121 (connections, connector cards, write claims), ADR-125 (sidebar levels)
**Changes:** the agent's Integrations page (design system §5.11). No contract, table, token or runtime change in this ADR. The first new connector in §6 needs its own small migration and is a separate PR.

## Context

What an agent can be connected to today is spread over four places, and each place uses its own words:

| Where | What it holds | Who owns it |
|---|---|---|
| Settings → Integrations (`routes/workspace/Integrations.tsx`) | Odoo, Google Sheets and Zoho CRM accounts. The secrets are sealed with the keyring and are never returned. | Workspace |
| Build → card library (`agents/cards/library.ts`) | About 40 cards. Some are connector actions (Odoo, Sheets, Zoho), some are templates for an HTTP, code, CRM or handoff tool, some are AI tasks or image generation, and some are marked "soon". | Agent draft |
| Build → Components → MCP server (`agents/model.ts` `newMcpTool`) | Any remote MCP server, with an allow-list and pinned tool descriptions (ADR-109). | Agent draft |
| The agent's Integrations page (`routes/connections/ConnectionsScreen.tsx`) | Four channel tiles that open the workspace's Channels page (ADR-114), and the Bridge API developer connections with webhooks. | Agent |

So a builder who asks "can this agent talk to Odoo?" has to know that the account is in Settings and the action is in the Build card library. Nothing shows in one place what an agent is already connected to.

What is not an integration, and stays out of the hub:

- **Polar** is how Wakeelk bills its own customers (ADR-106). It is not something a customer's agent uses.
- **The Inbox, CRM and tasks** are part of Wakeelk (ADR-112). They are not a third party. The agent's CRM and handoff tools appear under "Wakeelk", so a builder can find them, but they need no account.

## Decision

### 1. One catalogue, on the agent's Integrations page

The page `/w/:ws/b/:bot/connections` becomes a hub. Its sidebar label stays "Integrations" (ADR-125 Build group).

- The top of the page has a search box, two views and a row of category chips:
  - **Available** shows every entry.
  - **Installed** shows only what this agent uses now.
- Each entry is a card with the app's mark, its name, who provides it (the app's maker, or "Wakeelk" for built-in ones) and one line about it. It also has a state:
  - Installed;
  - Ready to install;
  - Needs an account;
  - Coming soon.
- Entries are grouped by category. On a wide screen the chips sit in a column at the start side; on a narrow one they sit in a row above the grid.
- The Bridge API developer connections stay on the same page, under the catalogue, unchanged. They are the developer path (thesis §1, ADR-005), not a catalogue entry.

The catalogue is **static data in the Studio** (`routes/connections/hub/catalogue.ts`), not a table. Each entry points at things that already exist. A new entry is a line in that file plus its copy in both languages. A database-backed or third-party marketplace is out of scope (§7).

### 2. Categories and entries

The category names are ours, chosen for our customers' jobs. Every ready entry below works today on `main`.

| Category | Entry | Kind | State today |
|---|---|---|---|
| Channels | WhatsApp, Messenger, Instagram, Web chat | channel | Ready. Opens the existing Connect flow on Channels with this agent preselected (ADR-114). |
| CRM and sales | Odoo | connector | Ready. Actions: find records, create a lead. |
| | Zoho CRM | connector | Ready. Actions: find contacts, create a lead, add a note. |
| | HubSpot | connector | Coming soon |
| Spreadsheets and data | Google Sheets | connector | Ready. Actions: find rows, add a row. |
| | Airtable, Notion | connector | Coming soon |
| Customer support | Chatwoot | card | Ready. Cards: add a private note, assign a conversation (HTTP templates with a secret token). |
| Payments | Payment link | card | Ready. A generic HTTP template with approval always. |
| | Stripe | connector | Coming soon, and the first one to build (§6) |
| Scheduling | Google Calendar, Calendly | connector | Coming soon |
| AI and media | AI tasks | card | Ready. Extract, classify, translate, summarise, on platform keys (ADR-088). |
| | Image generation | card | Ready. OpenAI or Google, on platform keys. |
| Automation | n8n or Make webhook | card | Ready. Starts the customer's own workflow; we do not run workflows (thesis §5 "never"). |
| Developer tools | HTTP request | card | Ready |
| | MCP server | mcp | Ready (ADR-109) |
| | OpenAPI import | connector | Coming soon (§6, second) |
| Wakeelk | CRM record and hand over | card | Ready. Wakeelk's own CRM and handoff tools (ADR-115). |

"Coming soon" entries are shown so builders can see what is planned, the same way ADR-116 shows "soon" cards. They have no button. A coming-soon entry is never counted as installed.

### 3. How an entry maps to what exists

```ts
type HubEntry = {
  id: string;                      // "odoo", "mcp", "whatsapp", …
  category: HubCategory;
  maker: "wakeelk" | string;       // shown under the name
  mark: { provider } | { channel } | { icon };  // existing marks only (AppMark, ChannelMark, lucide)
  ready: boolean;
  install:
    | { kind: "connector"; provider: IntegrationProvider; cards: LibraryCardId[] }
    | { kind: "cards"; cards: LibraryCardId[] }
    | { kind: "mcp" }
    | { kind: "channel"; channel: ChannelKind };
};
```

- A **connector** entry is one workspace connection provider (ADR-120 §1) plus the connector cards that use it (ADR-120 §2).
- A **cards** entry is one or more existing card library ids. Adding one calls the same `libraryTool()` that the Build library calls, so the tool is the same however it was added.
- An **mcp** entry adds the same tool that Build → Components → MCP server adds (`newMcpTool`).
- A **channel** entry links to the Channels page's Connect flow (`?connect=<kind>&agent=<botId>`).

The hub adds no tool kind and no way to run anything. It is a new door to the existing doors.

### 4. What "install on this agent" means

- **Installing adds tools to this agent's draft.** The draft store is already loaded for every agent page (`AgentLayout`, ADR-079 §3), and it autosaves. The hub edits it with the same `edit` command the card library uses.
- **Nothing goes live until the builder publishes.** The live agent never installs anything on itself (ADR-120 §3).
- **The install dialog shows:**
  - the entry's line;
  - for a connector, the account it will use, with a button to connect one in place using the existing `ConnectIntegrationDialog`, exactly as in Settings;
  - each action as a row with **Add** (or **Added** if the agent already has a tool from it);
  - a link to open the added tool in Build, where the builder sets the values the card leaves open, such as the spreadsheet id.
- **A connector card is bound to the workspace's first connection for its provider**, as in Build today (`connectorTool`). If there is none and the builder may not connect one (`integration.manage`), the dialog says who can. The card can still be added; publish validation then flags the missing connection.
- **"Installed"** is worked out from the draft. There is no separate install record:
  - a connector entry is installed when a `connector` tool uses its provider;
  - a cards entry is installed when a tool that one of its cards made is present (matched by kind, and for HTTP templates by name prefix);
  - MCP is installed when there is an `mcp` tool;
  - a channel is installed when a workspace channel of that kind is bound to this agent (`Channel.botId`).
  This keeps a single source of truth. Removing the tool in Build uninstalls it.
- **Uninstall is done in Build**, where tools are removed today. The hub's Installed view links each entry to its tool there. A second remove path would duplicate the confirmation rules.
- The workspace account stays when a tool is removed. Disconnecting an account is still done in Settings → Integrations, which warns what uses it.

### 5. Security

Nothing changes in how secrets or calls are handled. The hub only reuses existing flows, so:

- **Secrets stay in connections.** They are sealed with the keyring and are never returned, logged, traced or put in a prompt (ADR-120 §1, CLAUDE.md §9). The hub shows a connection's name and status only.
- **The model never sees or chooses** a connection, URL or credential. A connector tool pins `connectionId` and `fixed` outside the model's input (ADR-120 §2).
- **Every call to a third party goes through `apps/egress`** (`egressHttpPort` in `packages/connectors`, and egress for HTTP and MCP tools), with the SSRF policy.
- **Writes default to approval `always`** and use a write claim (ADR-121).
- **Permissions:** connecting an account needs `integration.manage`, and seeing accounts needs `integration.read`. Editing the draft needs the same right as Build.
- **Prompt injection:** the agent cannot install anything from a conversation. Installing is a draft edit made by a signed-in builder.

### 6. Which connectors to add first

Each new connector is a provider in `packages/connectors` plus its cards, the same shape as Odoo, Sheets and Zoho (ADR-120 "Consequences"). Recommended order:

1. **Stripe: payment links and payment status (recommended first).**
   - **Why:** the "Payment link" card is a placeholder HTTP template today (ADR-120 §5 said "payment links wait for a payments connector"). Selling in the chat is the most requested follow-up after a lead is captured. Stripe takes a single API key, so there is no OAuth app to register. It is small: one host (`api.stripe.com`), form-encoded requests, and a handful of actions.
   - **Actions:**
     - `create_payment_link`: a write that costs money, so approval is `always`. The builder pins the currency and the allowed price ids, or a fixed product. The model fills the quantity and, where the builder allows it, an amount within a pinned maximum.
     - `get_payment_status`: a read, by checkout session or payment link id.
     - `find_customer`: a read, by email.
   - **Auth:** a Stripe **restricted key** limited to Payment Links, Prices and Checkout Sessions (read). The connect form says so, and we check the key with a read call before saving. Test-mode keys (`rk_test_`, `sk_test_`) are labelled as test.
   - **Cost:** a migration that widens the provider check constraint, the contract enums, one credential check, three actions, the copy, the mark, and tests (two-tenant on the connection row, egress-only, redaction of the key).
2. **OpenAPI import (second).** The builder pastes an OpenAPI 3 document, picks operations, and each becomes an HTTP tool with its input schema taken from the document. The secrets are set as today. It covers "any REST API" without writing code. It adds no runtime: the output is ordinary HTTP tools. It needs a size cap, `$ref` resolution without network fetches, and a review of how the descriptions reach the model.
3. **Then, by demand:** Google Calendar or Calendly (bookings), HubSpot, Airtable, Notion. Each needs an OAuth decision first (ADR-120 §1a defers platform OAuth apps).

Not recommended: a native email, SMS or Slack sender. Those are channels or messaging, which ADR-112 and ADR-114 govern. They need their own decision.

### 7. Out of scope

- A database-backed catalogue, third-party publishing, ratings or install counts.
- Workspace-wide install. An entry is installed per agent. The account is per workspace.
- New channel kinds (thesis §5, ADR-112).
- A public, unauthenticated hub page.

## Options considered

- **A. Keep the current split.** It costs nothing, but it does not answer the request, and the builder still has to know where each part lives. Rejected.
- **B. A hub on the agent's Integrations page that reuses existing flows (recommended).** It needs no new data and no new runtime. It shows what this agent uses in one place.
- **C. A workspace-level hub under Settings.** Accounts are per workspace, but tools are per agent, so "installed" would need a second per-agent view anyway. Settings → Integrations stays the place to manage accounts.
- **D. An install table (`agent_integrations`).** It would duplicate what the draft already says and could drift from it. Rejected while install means "has the tool".

## Consequences

- One place answers "what is this agent connected to, and what else could it be?".
- The catalogue file and the card library must agree. A unit test checks that every card id an entry names exists in `LIBRARY`, and that every ready connector provider is in `IntegrationProvider`.
- Coming-soon entries are a promise. Each one has a row in the build plan, or it is removed.
- The Settings → Integrations gallery stays for account management. Over time it may link to the hub.

## Order (one PR each, stacked)

| # | PR | 🔒 |
|---|---|---|
| 50.1 | This ADR | |
| 50.2 | The hub on the agent's Integrations page: catalogue, search, chips, Installed and Available, the install dialog, every state, Arabic, shots, design review | |
| 50.3 | Stripe connection and its three cards (§6.1) | yes: a new credential type |

## Questions for Eyad

1. Is Stripe the right first connector, or is a local payment provider (Paymob, Fawry, Tap) more useful for Engosoft and the Gulf customers? The same shape fits any of them. Recommendation: Stripe first, because it is one key and has a test mode. Add Paymob next if Egyptian customers ask.
2. Should the hub's Installed view also allow removing a tool, or is linking to Build enough? Recommendation: link to Build for now (§4).
