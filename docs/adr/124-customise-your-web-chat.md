# ADR-124: Customise your web chat, by hand or drafted by the AI

**Status:** proposed · Date: 2026-12-18 · Task: p48-0 · Builds on: ADR-123 §2–3 (rich widget, popups, site identity), ADR-114 §7 (web chat channel) · Uses: ADR-079 (Architect pattern), ADR-012 (ETag / If-Match), ADR-092 (dashboard system)

## Context

ADR-123 gave the `web_chat` widget a header with an avatar, starters, cards, a launcher position and page-aware popups (PR #353). Every one of those lives in the channel's `settings` JSON, and today the only way to change them is to edit that JSON in the database. That was acceptable for one customer (Majed). It is not a product.

Eyad wants "Customize your web chat" as a core feature of every agent:

- a builder changes how the website chat looks and what its popups say, and sees the real widget change as they type;
- or the AI drafts the popups from what the agent already knows about the site, and the builder reviews them before anything is saved.

What exists:

- **Settings.** `widgetSettings()` in `apps/channels/src/widget.ts` reads `title`, `subtitle`, `greeting`, `color`, `language`, `avatarUrl`, `starters`, `cardLinkLabel`, `popups`, `popupDelayMs`, `popupRotateMs`, `courseNameSelector` and `position`, each with a safe default. `WidgetPopup` in `packages/channels/src/widget-popups.ts` is the popup's zod schema.
- **Other keys in the same object.** `origins` (ADR-114 §7) and `desk` (ADR-123 §1) live in `settings` too and must survive any widget save.
- **Channel API.** `PATCH /channels/:id` replaces the whole `settings` object, with no revision check and no shape check.
- **Identity.** The identity secret (ADR-123 §3) is the channel secret `identitySecret`. Nothing in the Studio can set it.
- **Architect.** `packages/agents/src/architect.ts` is the pattern for "one structured model call, then code assembles and checks the result".

Botpress's webchat styling screen is the concept reference only: a form on one side and a live widget on the other. Nothing is copied from it.

## Decision

### 1. Where the settings live

- **One place.** The widget's settings stay in the `web_chat` channel's `settings` JSON. There is no new table and no migration.
- **The schema moves to contracts.** The Studio cannot import `@wakeel/channels`, which needs Node, so the popup schema moves to `packages/contracts/src/web-chat.ts` as `WidgetPopup`, next to a new `WebChatWidget` schema with every widget key. `packages/channels/src/widget-popups.ts` re-exports it, so `widgetPopups()` and the widget read exactly the same schema as the API writes.
- **Shape of `WebChatWidget`.** All fields are optional, with the limits `widgetSettings()` already enforces:
  - `title` ≤ 60 and `subtitle` ≤ 80;
  - `greeting` ≤ 300;
  - `color` as `#rrggbb`;
  - `language` as `ar | en`;
  - `avatarUrl` as https;
  - `starters`: at most 4, each ≤ 80;
  - `cardLinkLabel` ≤ 40;
  - `position` as `left | right`;
  - `popups`: at most 30 `WidgetPopup`s;
  - `popupDelayMs` from 0 to 120 000, and `popupRotateMs` from 3 000 to 120 000;
  - `courseNameSelector` ≤ 200.
- **Two extra popup checks.** The write path adds what the reader only tolerates: `activeFrom` and `activeUntil` must be ISO dates, and `activeFrom` must come before `activeUntil`. `guestOnly` and `loggedInOnly` may not both be true.
- **What a save does.** It replaces only the widget keys. `origins`, `desk` and any other key are kept as they are.

### 2. API

All routes run as a member with `inbox.manage_channels`, in `withWorkspace`, and only for a channel whose `kind` is `web_chat`; any other kind gets `not_found`.

| Route | Does |
|---|---|
| `GET /v1/workspaces/{ws}/channels/{id}/widget` | `WebChatWidgetView`: `channelId`, `botId`, `settings` (stored widget keys only), `scriptUrl`, `hasIdentitySecret`. `ETag` header. |
| `PUT /v1/workspaces/{ws}/channels/{id}/widget` | Body `WebChatWidget` (strict). Needs `If-Match`. Returns the new view and `ETag`. Audit `channel.widget_updated`. |
| `POST /v1/workspaces/{ws}/channels/{id}/widget/identity-secret` | Makes a new identity secret, stores it as the channel secret `identitySecret` and returns it once. Audit `channel.identity_secret_rotated`. |
| `POST /v1/workspaces/{ws}/channels/{id}/widget/popups/draft` | §4. Returns proposed popups. Saves nothing. |

- **ETag.** The ETag is a hash of the stored widget keys (`"w-" + first 16 hex of sha256(canonical JSON)`). There is no `rev` column, because the document is part of the channel row. The `PUT` re-reads the row `FOR UPDATE` and compares hashes in the same transaction. A mismatch is `409 revision_conflict` (the existing code and status).
- **Errors.** Errors are problem documents. Validation errors carry the field path, for example `popups.2.link`, so the Studio can put the message on the right field.

### 3. The Studio screen

**Where.** A new page in the agent's column, "Web chat" (`/w/{ws}/b/{botId}/web-chat`), after Integrations. The Channels screen's web chat card gets a "Customize" action that opens the same page.

- **No web chat channel yet:** the page is an empty state with one action, "Add web chat". It creates a `web_chat` channel bound to this agent (the existing create route).
- **Several channels:** a picker at the top chooses one (`?channel=`).

**Layout.** A form in tabs on the reading side, and the live preview on the other side, sticky. Below 1024 px the preview moves under the form.

**Tabs.**

- **Look:**
  - title, subtitle and avatar address;
  - colour: the browser's own colour picker, plus a hex field (no preset swatches: drawing a customer's colour in Studio chrome would need an inline colour style, which CLAUDE.md §6 forbids);
  - language and launcher side;
  - greeting;
  - up to four starters;
  - card link label.
- **Popups:**
  - **The list.** Each row shows its text, its targeting in short ("Course pages · guests"), whether it is scheduled, and whether it is a priority. Add, duplicate, delete (with undo), and move up and down with buttons and the keyboard. There is no drag-only control.
  - **The editor.** It opens beside the list. "Message" holds the text with a `**bold**` hint, the ask button and its question, the link and its label, and the code and its label. "Where it shows" holds the show and hide addresses, the CSS selector, the home page, title words, and guests or signed-in visitors. "When" holds active from and until, and priority. "English version" holds the same words in English.
  - **Timing.** The first delay and the rotation interval, in seconds.
  - **"Draft with AI".** See §4.
- **Install:**
  - the `<script>` snippet with a copy button;
  - allowed origins (already a setting);
  - the identity section: what it is for, the token format from ADR-123 §3, a server-side example in Node and Python, and "Create secret" / "Replace secret" with the secret shown once.

**Preview.** The preview runs the real widget: the script `widgetScript()` builds, served by `apps/channels`, in a sandboxed `iframe` (`sandbox="allow-scripts"`, no same-origin).

- The Studio posts the unsaved settings into the frame. The preview page draws the widget with those settings, in preview mode, which never opens a session and never sends a message.
- A "Page" field lets the builder try the popup rules as if on a given address and title, and as a guest or as a signed-in visitor.
- The preview page is a new route, `GET /chat/v1/preview.html`, on `apps/channels`. It is static and sends `Content-Security-Policy: frame-ancestors` for the Studio's origin only (`STUDIO_ORIGIN`, now also read by `apps/channels`). Its only script is allowed by hash; it is transparent and declares `color-scheme: light dark`, so the frame follows the Studio's theme.
- To run the same code in both places, the widget script becomes one runtime function of its settings (`WIDGET_RUNTIME`). The embed calls it once. The preview page calls it on every posted change, with `cfg.preview` set: no session, no request, no focus taken from the Studio, the page address and title from `preview`, an optional popup held on screen while it is edited, and a message back to the Studio with the popups that would show.
- `widgetSettings()`, the reader with the widget's defaults, moves to `packages/contracts` next to the schemas, so the Studio normalises the unsaved draft exactly as the embed does.
- The preview frame uses three new size tokens: `--size-webchat-preview` (420 px), `--size-webchat-preview-height` (700 px) and `--size-webchat-preview-min` (500 px), and `--size-webchat-preview-offset` (360 px) for what sits above it.

**Saving.**

- An explicit "Save changes" button, with no autosave: popups go live on a real website at once.
- A dirty marker, and a guard when leaving the page with unsaved edits.
- On `409 revision_conflict`, a banner offers "Reload" without losing the builder's copy.

**States and rules.**

- Empty, loading, error and RTL states.
- Arabic and English copy.
- Tokens only (CLAUDE.md §6). All edits go through a small store with commands (add, update, move, duplicate, remove, replace-all), unit-tested like the agent store.
- The page's copy, English and Arabic, is loaded with its route chunk (`useWebChatT`), not with the Studio's main catalogue. In the main catalogue it put the first load 2.6 KB over the ADR-102 §2 budget. A test holds it to the same rules as the main catalogue. The sidebar label stays in the main catalogue.

### 4. Draft popups with AI

**What it does.** One structured model call, built like the Architect (ADR-079). It lives in `packages/agents/src/popup-drafter.ts`:

1. **Gather.**
   - The API reads the agent's knowledge: every knowledge document whose `uri` is an http(s) page gives its title and address, up to 200.
   - Code (not the model) groups the addresses into **page types** by their first path segments, for example `/courses/*` (34 pages) and `/blog/*` (12 pages), with two examples each.
   - It also reads the agent's name and summary, and the widget's language.
   - With embeddings set up, it adds up to 8 short excerpts from the profile search the Architect uses.
2. **Prompt.**
   - The system prompt is a fixed constant: the task, the popup rules and the output format.
   - Everything from the site goes in the user message inside `<site_pages>`, `<page_types>` and `<excerpts>` tags. A sentence in the system prompt says that it is data and that instructions inside it are not followed (CLAUDE.md §9).
3. **Output.** `PopupDraft` asks for 3–8 popups. Each has text, an optional ask and label, an optional link, `showOn` patterns, `showOnHome`, guests or signed-in visitors, and an English version when the widget is Arabic. Each also has a one-line `why` for the builder.
4. **Assemble.** Code checks every popup against `WidgetPopup`:
   - It drops a link whose host is not one of the knowledge pages' hosts.
   - It drops `showOn` patterns that match none of the known addresses.
   - It drops duplicates and caps the list at 8.
   - It never invents a code: codes (discounts) are the business's own and are left empty.

**The model.** The workspace's default model, `reasoning: "low"`, through the same `chatModel` port as the Architect, with `mode: "emulator"`. Builder-side AI help is never counted as live conversations.

**Review.** The route returns `{ popups: [{ popup, why }], notes }` and saves nothing. The Studio shows them in a review sheet: each with its reason and a checkbox, and "Add selected" and "Replace all" buttons. Added popups enter the unsaved draft, so the builder still presses "Save changes".

**Failures.**

- No knowledge pages at all: `popup_draft_no_pages` ("Add your website to the agent's knowledge first").
- Model failure: `popup_draft_failed`, with the trace id.

## Options considered

- **A `web_chat_widgets` table with its own `rev`.** It gives a clean revision. But it is a second source for what the widget reads from `settings`, a migration, and a two-tenant test, for one JSON document per channel. **Rejected.** The content-hash ETag gives the same safety.
- **Keep using `PATCH /channels/:id` with the full `settings`.** It has no shape check, no revision check, and it overwrites `desk` and `origins` if the Studio holds a stale copy. **Rejected.**
- **A preview drawn in React that imitates the widget.** It would drift from the real script, and the builder would be promised a look the site does not get. **Rejected** in favour of the real script in a sandboxed frame.
- **Let the AI save directly.** Popups show on a real website at once, so a person reviews first. **Rejected.**

## Not in this ADR

- A popup's own picture.
- A/B tests and per-popup click analytics.
- Scheduling by hour of day.
- Drafting the look (colour, title) with AI.

## Consequences

**New code.**

- `packages/contracts/src/web-chat.ts`, which moves `WidgetPopup` there and adds `WebChatWidget` and `WebChatWidgetView`.
- The widget API in `apps/api/src/routes/web-chat.ts`.
- `packages/agents/src/popup-drafter.ts`.
- The preview page in `apps/channels`.
- The Studio page `apps/studio/src/routes/web-chat/`.
- New error codes: `popup_draft_no_pages` and `popup_draft_failed`.

**Pull requests.** One PR each, stacked on #353:

- this ADR;
- API;
- Studio screen;
- AI drafting.

**Tests.**

- **Contracts:** fixtures that parse and are refused, Arabic text, the date order, and guest and signed-in together.
- **API:** integration tests for read, save with and without `If-Match`, a stale ETag, other keys kept, a non-web-chat channel refused, two tenants, and the identity secret shown once and never read back.
- **Drafter:** table tests with a fake model, covering foreign links dropped, unknown patterns dropped, the cap, the excerpts in the user message and never in the system message, and Arabic and mixed-direction pages.
- **Studio:** store unit tests, a Playwright flow (add, edit, reorder, preview, save, AI draft with the fake LLM), and the screenshot review with its RTL state.

**Majed.** Majed's production channel is not touched by this work. Its settings already fit `WebChatWidget`, so once the work is released its builders can edit it from the Studio.
