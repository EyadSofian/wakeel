# ADR-123: A rich web chat widget and a verified site identity (Majed on Wakeelk alone)

**Status:** proposed · Date: 2026-12-18 · Task: p47-2 · Amends: ADR-114 §7 (web chat), ADR-107 (end-user context) · Uses: ADR-093/122 (page cards), ADR-112–114 (inbox)

## Context

On 2026-12-18 Eyad decided that Majed, Engosoft's website assistant, runs on Wakeelk alone:

- Botpress is cancelled (the Botpress bot will be deleted; no switch back).
- The «نور» widget and the Express bridge in the `majed` repo are cancelled too. The widget, the brain and the hand-over to people all live in Wakeelk.
- Majed should look more professional than before: course cards with pictures (without prices, ADR-122), buttons, and a trainee who logs in to engosoft.com should be greeted by name with their courses known.

What Wakeelk has today:

- **The `web_chat` channel (ADR-114 §7).** A script tag, an anonymous visitor token, polling, and messages into the Inbox. The Inbox hands each message to the agent through the internal Bridge, and hand-overs land in the Inbox (Resume AI).
- **The widget (`apps/channels/src/widget.ts`)** shows plain text bubbles only. It has an emoji launcher, which breaks the design rules. It knows nothing about who the visitor is or which page they are on.
- **The Inbox's renderer (`packages/inbox/src/render.ts`)** turns cards, carousels and choices into text, which suits WhatsApp. On the website, though, the course picture is lost.
- **The agent (ADR-107)** reads `user.attributes` and per-message `metadata` as a `<user_context>` block. Web chat fills neither.

What the old stack did that has to be kept:

- **The Odoo module `ai_user_context_webhook`** (in `Moatyaa/engosoft-odoo-addons`, with a copy in the `majed` repo) injects the widget on every page. It serves `/ai_webhook/user_context` to the logged-in user's browser: name, email, enrolled courses, progress, next lesson and events. The widget passed this payload on as it was, so **any visitor could forge it**.

## Decision

On 2026-12-18 Eyad chose to **keep Chatwoot** as the place where Engosoft's staff take over. So the website chat is a Wakeelk widget in front of a Chatwoot API inbox, and Majed answers that inbox through the existing Chatwoot adapter. Nothing in the chain is Botpress or «نور».

```
engosoft.com (Odoo) ── <script> Wakeelk widget ──▶ apps/channels  (web_chat, desk: chatwoot)
                                                     │  Chatwoot account API (existing token)
                                                     ▼
                                   Chatwoot API inbox (29) ── agent bot ──▶ adapter-chatwoot pair ──▶ Majed (Bridge)
                                                     ▲                                                     │
                                   staff reply here  └──────────── cards, choices, text ◀──────────────────┘
```

### 1. A Chatwoot desk for the web chat channel

- A `web_chat` channel gets an optional **desk** setting: `{ kind: "chatwoot", baseUrl, accountId, inboxId }`, with the account token as a channel secret. The existing `CHATWOOT_API_TOKEN` is reused; it is not rotated.
- **With a desk,** the channel's widget routes stop using the Wakeelk Inbox. `apps/channels` becomes a thin proxy:
  - The first message creates or finds the Chatwoot contact (by the verified identity, §2, or by the visitor id) and a conversation in that inbox.
  - The visitor token then carries the contact and conversation ids, signed.
  - Messages are posted as `incoming`, with the page (§3) as `content_attributes.page`.
  - `GET …/messages` reads the conversation's public messages from Chatwoot and returns: bot and staff messages, `content_type` (`text`, `cards`, `input_select`), `content_attributes` and attachments. Private notes are never returned.
  - Reads are cached for one second per conversation, so open widgets do not hammer Chatwoot. Push through the inbox webhook is a later step.
- The Chatwoot agent bot on that inbox points at an `adapter-chatwoot` pair for Majed's Bridge connection. The adapter is unchanged except for one thing: a text whose last line is `[[buttons: a | b]]` becomes an `input_select`. Agents cannot send a `choice` message yet (ADR-108).
- **Hand-over is the adapter's** (private note with the summary, `open`, team 2, label `bot-handoff`). Setting the conversation back to `pending` gives it back to Majed. Staff replies reach the widget through the same read.

### 2. The widget, professional and rich

The widget renders everything with `textContent` and `dir="auto"`, never HTML from the network:

- Cards (`cards`): the picture (`https` only, `referrerpolicy="no-referrer"`), title, description, link buttons and postback buttons. Several cards scroll sideways.
- Choices (`input_select`): pills that send their value. The pills go away once one is picked.
- Images and file attachments.
- Plain links are made clickable.

Look and feel:

- Header with avatar, name and subtitle.
- An avatar launcher (no emoji).
- A typing indicator while waiting for the first reply.
- Up to four starters before the first message.
- RTL by channel language.
- Accent colour from settings.

Settings add `avatarUrl`, `subtitle` and `starters`. Polling is 1 s for 30 s after a send, then 3 s while open and 15 s while closed.

### 3. A verified site identity, and the page

- A channel can have an **identity secret** (write-only, shown once). The host site signs a token on its own server:

  ```text
  base64url(JSON { sub, name?, email?, phone?, attributes?, exp }) + "." + hex(HMAC-SHA256(secret, payload))
  ```

  `exp` is at most 24 h away, and `attributes` is at most 8 KB.
- The page sets `window.WakeelkChat = { identity }`, and the widget sends it with the session request.
- `apps/channels` checks the token in constant time:
  - **Valid:** the Chatwoot contact is found or created with `identifier = site:<sub>`, so a trainee keeps one contact on every device. Name and email are set, and `attributes` go to the contact's `custom_attributes`. The adapter already passes these to the agent as `user.attributes` (ADR-107).
  - **Invalid or expired:** it is ignored with a logged code, and the visitor stays anonymous. Nothing the browser sends unsigned is trusted as identity.
- Each message carries `page: { path, title }`. The adapter passes `content_attributes.page` as message metadata, so Majed knows the page, labelled as reported by the browser.

### 4. The Odoo module

`ai_user_context_webhook` 17.0.5.0.0 (addons repo):

- It injects `<script src="https://api.wakeelk.org/chat/v1/<channel id>.js" async>` instead of «نور».
- For a logged-in user, it renders the signed identity. The token is built on the Odoo server from `build_full_payload`, reduced to `isEnrolled`, name, email, the first three courses with progress and next lesson, and the totals.
- It reads the channel id and identity secret from System Parameters (`wakeelk.chat_channel_id`, `wakeelk.chat_identity_secret`).
- `/ai_webhook/user_context` stays, unused by the widget.

### 5. Majed's agent

- Majed is unchanged except for the cards (ADR-122) and the fast model.
- Its `handoff_to_staff` tool is the adapter's hand-over.
- The n8n tools stay.
- **The idle follow-up**, which «نور»'s bridge sent after 3 minutes, moves to the adapter's inactivity feature. It is built for router pairs (ADR-110 §2) and can be extended to agent-bot pairs.

## Not built in this ADR

The old widget's other features are left out for now:

- page pop-ups and teasers (`website_popup_manager` in Odoo can show them);
- voice notes;
- file uploads (ADR-114 §7 files);
- the newsletter opt-in;
- drag and snap of the launcher.

## Consequences

- **Staff:** Engosoft's staff keep Chatwoot (inbox 29, team 2). Every customer, bot and staff message is in Chatwoot, as with «نور».
- **New code:**
  - the desk proxy and identity check in `apps/channels`;
  - the richer widget;
  - the adapter's buttons line;
  - the Odoo module change.
- **Not used for this channel:** the Wakeelk Inbox.
- **Identity:** one identity scheme serves any customer with a logged-in site.
- **Tests:**
  - the widget renders cards, choices and images from fixtures, in Arabic and mixed direction;
  - identity tokens are accepted, then refused when tampered, expired, from another channel or over size;
  - the proxy never returns private notes and never trusts a conversation id the token does not carry;
  - the buttons-line parse;
  - two-tenant tests on any new query.
