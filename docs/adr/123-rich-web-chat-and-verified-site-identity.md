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

### 1. Rich messages on web chat

- **Inbox side.** When the Inbox stores an agent message for a channel whose capabilities say `rich: true`, it keeps the original Bridge payload in `inbox_messages.payload.bot`. That payload can be a card, a carousel, a choice or an image. The text rendering stays in `body` for the Inbox screen and for search.
- `web_chat` declares `rich: true`. No other driver changes.
- **Widget messages route.** `GET /chat/v1/<id>/messages` returns `bot` next to `text` when the message has one.
- **What the widget draws, all with `textContent` and `dir="auto"`, never HTML from the network:**
  - cards: the picture (`https` only, `referrerpolicy="no-referrer"`), the title, the subtitle and link buttons;
  - carousels: horizontal scroll with snap;
  - choices: quick-reply pills that send their value;
  - images.
- **Buttons from agents.** An agent cannot send a `choice` message yet (ADR-108 is unfinished). Until it can, a reply whose last line is `[[buttons: a | b]]` becomes a `choice` in the Inbox outbound step, before storage. This happens on every channel, so WhatsApp gets numbered options instead of a raw tag. The Studio test chat applies the same parse.
- **Widget look.**
  - Header: avatar, name and "online" line.
  - Launcher: the avatar, or an icon from the icon set (no emoji).
  - A typing indicator while a turn runs.
  - Links in the text are clickable.
  - Colour comes from the channel's accent setting. The widget's CSS is generated from tokens (no raw colours in components).
- **Settings.** `avatarUrl`, `subtitle`, `launcherLabel` and up to four `starters`, which are shown as pills before the first message.
- **Faster replies.** The widget polls every 1 s for 20 s after each send. SSE for the widget is a later step.

### 2. A verified site identity

- **The secret.** A web chat channel can have an **identity secret** (a workspace secret, write-only, shown once, like a bridge key).
- **What the site signs.** For a logged-in user, the host site signs a short token on its server:

  ```text
  base64url(JSON { sub, name?, email?, phone?, attributes?, exp }) + "." + hex(HMAC-SHA256(secret, payload))
  ```

  `exp` is at most 24 h away, and `attributes` is at most 8 KB.
- **How the widget uses it.** The widget reads it from `window.WakeelkChat = { identity }` and sends it on `POST /chat/v1/<id>/identify` with the visitor token.
- **What the channel service does with it:**
  - It verifies the token in constant time.
  - It links the visitor to the identity `site:<sub>`, so a trainee keeps one thread on every device.
  - It stores name, email and phone on the contact.
  - It sends `attributes` as the Bridge user's attributes (ADR-107 §1).
  - A bad or expired token is ignored with a logged code. The visitor stays anonymous.
- **Trust.** Nothing the browser sends unsigned is trusted as identity.
- **Page per message.** Each message carries `page: { path, title }` from the browser as message metadata (ADR-107 §2). It is labelled as page data the visitor's browser reported. It is never used as identity.

### 3. The Odoo module

`ai_user_context_webhook` 17.0.5.0.0, in the addons repo, does three things:

- It injects `<script src="https://api.wakeelk.org/chat/v1/<channel id>.js" async>` instead of «نور».
- For a logged-in user, it renders `window.WakeelkChat = { identity: "<token>" }`. The token is signed on the Odoo server from `build_full_payload`, reduced to:
  - `isEnrolled`;
  - name;
  - the first three courses with their progress and next lesson;
  - the totals.
- It stores the channel id and the identity secret in System Parameters (`wakeelk.chat_channel_id`, `wakeelk.chat_identity_secret`, group `base.group_system`).

`/ai_webhook/user_context` stays for other users of it, but the widget no longer calls it.

### 4. Majed's agent

- **Hand-over.** It uses the `handoff` tool. The Inbox unassigns the thread, writes the summary as a note, and staff answer from the Wakeelk Inbox. Chatwoot inbox 29 and team 2 are no longer used for the website.
- **The three n8n tools stay:** notes PDF, calendar and quiz e-mail.
- **The idle follow-up**, which the bridge did before, has no home yet. Scheduled messages are not built (ADR-114 has none). It is left out until an inbox automation exists, and the report says so.

## Not built in this ADR

The old widget's other features are left out for now:

- page pop-ups and teasers (`website_popup_manager` in Odoo can show them);
- voice notes;
- file uploads (ADR-114 §7 files);
- the newsletter opt-in;
- drag and snap of the launcher.

## Consequences

- **Engosoft's staff** answer website hand-overs in the Wakeelk Inbox, not in Chatwoot. They need Wakeelk accounts in the Engosoft workspace.
- **One identity scheme** serves every customer who has a logged-in site, not only Odoo.
- **New table columns: none.** The rich payload goes in the existing `inbox_messages.payload` JSON, parsed with its schema.
- **Tests:**
  - the widget renders a card, a carousel and choices from fixtures, in Arabic and in mixed direction;
  - the identity token is accepted, then refused when tampered, expired, from another channel or over size;
  - the `[[buttons:]]` parse handles a single option, empty labels and Arabic;
  - two-tenant tests on the identify route.
