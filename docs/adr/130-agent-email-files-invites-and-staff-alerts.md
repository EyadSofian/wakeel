# ADR-130: E-mailed files, calendar invites, staff alerts and a silent-customer follow-up

**Status:** accepted · Date: 2026-12-22 · Extends: ADR-120 (connector cards), ADR-128 (write-tool approval), ADR-020 (egress), ADR-123 §1 (Chatwoot adapter)

**Owner decision:** Eyad, 2026-12-22, translated from Arabic: "Set up the timeout part and all of these inside the platform too. They should not each be a workflow; they will all be nodes or cards inside the platform, inside Wakeelk as a feature." The mail route on egress (§5) still needs a security review before merge (🔒).

## Context

Majed depends on five things outside Wakeelk:

| What | Where today |
|---|---|
| Quiz result as a Word file by e-mail | n8n webhook |
| Notes as a file by e-mail | n8n webhook |
| Study session in Google Calendar | n8n webhook |
| E-mail to staff on a new conversation or hand-over | The Majed bridge calls an n8n webhook; it stops when Majed leaves the bridge |
| A quiet customer is handed to a person | An n8n "Timeout" workflow |

The webhooks take no credential: whoever learns an address can send e-mail from the customer's mailbox. Wakeelk had an e-mail transport for account mail only.

## Options

1. **Keep n8n and add a secret header.** Least work, but a second system stays in the path of every agent.
2. **Two connector cards and two agent settings** *(chosen)*. Each is a narrow feature with a fixed shape.
3. **A general workflow builder.** Refused by the product rules (CLAUDE.md §9).

## Decision

1. **`email` is a connection (ADR-120 §1):** the customer's own SMTP mailbox, so mail comes from their address and needs no DNS change. Server name, port 465 or 587, username, password (sealed) and sender. Connecting signs in and sends nothing.
2. **Two cards.** Both write, so ADR-128 applies and the default approval is `confirm`.
   - `send_document`: a title, a summary and sections of plain text, each optionally marked correct or incorrect. Wakeelk draws the Word file (`.doc`) and repeats the whole text in the message. The model never writes HTML; every value is escaped.
   - `send_invite`: a title, a local day and time, and a length. The card fixes the time zone. The invitation is iCalendar (`.ics`), which Google, Outlook and Apple calendars open. A time that is past or does not exist in that zone is refused, never moved.
   - The recipient is the end user's `email` attribute. A card may also allow an address the customer typed (`recipient: given`). The model cannot add a second recipient.
3. **`alerts` on the agent:** a mailbox, up to ten addresses, and two switches: new conversation, and hand-over. The e-mail carries the name, contact details, first message, page, reason, summary and, when the host reports one, a link to the conversation. It is sent by its own job after the turn, once per conversation and once per hand-over. The queued job holds ids only. The link (`metadata.conversationUrl`) is removed from what the model reads.
4. **`followUp` on the agent:** minutes of silence after the agent's reply, an optional message to the customer and an optional note for the team. When the time passes, the message is sent and the conversation is handed over, once. It uses the existing `expires_at` timer and `timeout` event (architecture §4.3), runs no model and counts no AI turn. A message from the customer that arrives with the timer wins.
5. **Mail leaves only through `apps/egress`,** as `POST /v1/mail`. It accepts the platform's bearer token and refuses sandbox capability tokens, so tenant code cannot send mail. The server name passes the same address policy as every fetch, and the socket goes to the checked address. TLS is required, with a certificate for that name, before the password is sent. The caller sends fields, never raw MIME; a line break in any header field is refused. Logs hold the server, port, counts and code, never an address, text or credential.
6. **Limits:** 10 customer e-mails per conversation and 500 per workspace in 24 hours. `agent_emails` holds one row per e-mail, without an address or text.
7. **Test chats and evals send nothing,** alert nobody and are never followed up.

## Failures

- A send that certainly did not happen (refused, wrong password, unreachable) frees its receipt, so it may be tried again. One whose outcome is unknown is never repeated (ADR-121).
- A refused sign-in marks the connection as expired on the Integrations page.
- An alert is retried up to five times, except after a refused sign-in or an unknown outcome. The final result, either way, is a `staff_alert` step in the turn's trace. A failed alert never changes the reply.

## Consequences

- `nodemailer` (MIT-0, no dependencies) is added to `apps/egress` only.
- New: provider `email`, five error codes, migration 0049, the neutral mark colour `--brand-mark-email`.
- The n8n workflows are switched off only after Majed runs on Wakeelk.
- **Known limit:** when a person starts answering in Chatwoot without a hand-over, Wakeelk is not told, so the follow-up can still run. A router pair with its own inactivity note (ADR-110 §2) should not also set `followUp`.
