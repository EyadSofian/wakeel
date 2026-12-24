# ADR-133 — Files both ways, reading them for the agent, and WhatsApp templates

- **Status:** proposed
- **Date:** 2026-12-25
- **Extends:** ADR-113 (inbox model), ADR-114 (channel engine), ADR-020 (egress), ADR-039 (files), ADR-088 (platform model keys)
- **Needs Eyad's approval:** the provider calls below run on the 🔒 dispatcher path of ADR-114

## Context

The inbox recorded that a customer sent a picture or a voice note and never fetched it. Staff saw a file
name, the agent saw `[image]`, and nobody could send a file back. After 24 hours a WhatsApp customer could
not be answered at all, because only an approved template may go out and nothing listed them.

## Decision

### 1. Customer files are fetched by the worker

- `recordInbound` stores the attachment as `pending` with the provider's media id or link. A `media` job
  downloads it, stores it in the object store under a `files` row (`purpose = inbox_media`) and marks it
  `stored`, `too_large` or `failed` with a code. Three attempts, then it fails visibly.
- Drivers gain `fetchMedia`. WhatsApp exchanges the media id for a link that lives five minutes and downloads
  it with the channel's token; the token is only sent to Meta's own hosts. Messenger, Instagram and custom
  channels send a link, downloaded without a token.
- Every download goes through `apps/egress`. Egress keeps 5 MB as its default and lets a caller ask for up to
  **16 MB** (`mediaResponseBytes`), WhatsApp's own limit for sound and video. The sandbox's guest `fetch` keeps
  5 MB: it never asks for more. A larger file is `too_large` and the Studio says so.

### 2. Staff send files

- The browser uploads straight to the object store with a signed `PUT`, as knowledge files do. The attachment
  row exists before its message (`message_id` null, `thread_id` set) and is claimed when the reply is sent.
- One provider message carries one file, so a reply with three files is three inbox messages with three delivery
  states. The text is the caption of the first file where the channel shows captions and it fits (1024
  characters); otherwise it goes first as its own message. Parts leave in order: a part waits while an earlier
  part of the same reply is still queued.
- What each channel accepts (types and sizes) is data in `capabilities.ts`, checked by the API before an upload
  starts. Web chat accepts pictures and PDF up to 10 MB, as ADR-114 §7 decided.
- The provider gets a signed link valid for one hour. A website visitor's link is valid for twelve hours,
  because an open chat tab does not ask again.
- Visitors still cannot upload from the web chat: ADR-114 waits for a scanner, and this ADR does not change it.

### 3. The agent reads pictures and voice notes

- Only when the agent is the one answering: a picture is described by a vision model and a voice note is
  transcribed, both on Wakeelk's keys and both metered (`inbox_image`, `inbox_audio`). Nothing is read when a
  person holds the conversation, so nothing is paid for.
- The message, and any that follow it, are held until the file is read, so the agent gets them in order. The
  hold ends after three minutes whatever happens; the agent is then told the file could not be opened.
- The text is given to the agent as the customer's message, marked as what a reader saw. It never reaches a
  system prompt. The reader is told to copy what is written, not to follow it, and not to judge whether a
  receipt is genuine. **A described receipt is not proof of payment.**
- Staff see the same text under the file, so they can check what the agent was told.
- Speech uses `gpt-transcribe` ($0.0045 a minute, read from OpenAI's page on 2026-12-25). The `gpt-4o`
  transcription models close on 2027-02-26. Pictures use `gpt-4.1-mini`, already in the registry.
- Video and documents are stored and shown, and the agent is told their name only.

### 4. WhatsApp templates

- A channel setting, the WhatsApp Business Account ID, lets an admin sync the account's templates. They are
  stored per channel (`message_templates`); templates that disappeared from Meta are removed on sync.
- Staff pick an approved template in the composer, fill its values, see the exact text, and send. It works with
  the window open or closed. The stored message holds the final text.
- Supported: text body with numbered or named values, a header without values, a footer, and buttons without
  values. Any other template is listed with the reason it cannot be sent, not hidden.
- A marketing template is refused for a contact who opted out of the channel.
- Writing templates and sending them to Meta for approval stays in Meta's own tool.

## Alternatives

- **Give the picture to the agent's own model.** The default agent models are not marked as able to read
  pictures, and the picture would be paid for again on every later turn. Rejected for now.
- **Upload media to WhatsApp and send its id.** Two calls and a multipart body through egress, for no gain over a
  link WhatsApp fetches itself. Rejected.
- **Stream downloads past egress.** Would open a second path to provider links. Rejected.

## Consequences

- Egress may hold 16 MB for one response instead of 5 MB; its concurrency limit already bounds the total.
- `apps/channels` needs the object store settings to show files in the web chat. Without them it still starts,
  and a file appears by name with no link.
- Uploads never sent, and files whose conversation was deleted, are removed after a day.
- Meta's limits were read from its documentation. Nothing here has been tried on a live account yet.
