# ADR-114: Channel layer, internal Bridge and the inbox runtime

**Status:** proposed (2026-12-17). 🔒 on the public webhook intake and the outbound dispatcher.
**Depends on:** ADR-112, ADR-113, ADR-005 (Bridge), ADR-020 (egress), ADR-111 (one VPS), ADR-110 (agents behind Chatwoot).
**Rules ported from:** Avenor CRM inbox (parsers, window policy, persist-then-ack, dispatch-time checks). Concepts only.

## Context

The inbox must receive messages from channels, show them to people, let an agent answer, and send replies. Public webhooks are the most exposed surface Wakeelk will own, and outbound sending is where "it said it sent but didn't" bugs live. Agents must stay unaware of channels (ADR-112 §3).

## Decision

### 1. One channel contract

Every channel kind is a module in `packages/channels` implementing:

```ts
interface ChannelDriver {
  kind: ChannelKind;
  capabilities(channel): Capabilities;           // window, media types, receipts, templates, max length
  verify(request, channel): VerifyResult;        // signature or token check on the raw body
  parse(rawBody, channel): ParsedBatch;          // messages, statuses, reactions, read marks
  send(command: OutboundCommand, channel): Promise<SendResult>; // sent | rejected | retry_later | unknown
  health(channel): Promise<ChannelHealth>;
}
```

The inbox core never branches on the kind, only on capabilities. A driver has no database access; it takes and returns plain values, so it can be tested with recorded payloads and no network.

Phase 38 ships two drivers: **`web_chat`** (a script tag and a widget, visitor tokens) and **`simulator`** (staff type as a customer; never metered, never leaves the platform). Later phases add `whatsapp` (ADR-116), `instagram`, `messenger`, `telegram`, `email`.

### 2. Intake: `apps/channels`

A new small service holds every public channel route (`/hooks/<kind>/v1/<channel id>`, `/chat/v1/…`). The API keeps session and bridge-key routes only.

1. Read the raw body with a size limit.
2. `verify` against the channel's secret. Failure → 401, logged with a code, nothing stored.
3. **Store first:** insert into `channel_receipts` with a payload hash (unique per channel, so a replay is a no-op), then acknowledge `200`. Acknowledging before storing is forbidden.
4. A BullMQ job `channel-inbound` processes receipts in order per thread: parse → find or create identity, thread and cycle → insert message (idempotent on `provider_message_id`) → publish realtime → enqueue agent work if the handler is `ai`.
5. A failed receipt keeps its row, error code and attempt count and appears in the channel's health view. Nothing is dropped silently.

The channel id in the URL is random and unguessable, but is not the secret: the signature is. Rate limits per channel and per IP apply before parsing.

### 3. Internal Bridge: how an agent answers an inbox thread

- When a thread's handler is `ai`, the inbound job calls the same inbound path the Bridge API uses (`packages/bridge`, ADR-005) for the channel's internal connection (ADR-113 §1). Same idempotency, same turn queue, same traces, same quotas, same Studio emulator behaviour.
- The agent's replies arrive as `outbox_events` rows (`message.created`, `typing`, `handoff.requested`, `turn.completed`, `error`). An in-process consumer, `inbox-outbound`, turns each `message.created` into an `inbox_messages` row (author `agent`) and an `outbound_messages` row, and sends it through the dispatcher. No HTTP, no signing, no egress hop for this leg.
- **Debounce:** a customer who sends three messages in two seconds produces one agent turn (default 2 s, 15 s while a voice note is being transcribed). The per-conversation turn ordering of ADR-008 still applies.
- **Handoff:** `handoff.requested` sets the cycle handler to `unassigned`, writes the reason and summary as a note, and notifies members (realtime, and email once ADR-116 allows). The agent stays silent for that thread until **Resume AI**, which maps to the existing `POST …/handoff/release`.
- **Takeover:** a member's reply or claim sets `ai_paused`; the dispatcher cancels queued agent sends (§4). The runtime conversation is told with the existing handoff state so the agent also stays silent and records later inbound messages.
- **Agent writes to the inbox are tools, not side effects:** none in Phase 38. CRM and task tools arrive in ADR-115 and follow ADR-110's bound-field rule.

### 4. Outbound dispatcher

One BullMQ worker `outbound-dispatch`, one job per `outbound_messages` row.

1. Lease the row (`queued` → `sending`) with a lease epoch; a crashed worker's lease expires and the row is retried.
2. **Re-validate** (the ADR-113 §4 list). Failure → `cancelled` with a code.
3. Call `driver.send` through `apps/egress` (ADR-020). Provider URLs are fixed per driver; the tenant never supplies one.
4. Map the result: `sent` (record provider id), `rejected` (`failed` + a mapped, localised reason), `retry_later` (backoff 5 s, 30 s, 2 min, then `failed`), `unknown` (never auto-retried).
5. Receipts from the provider update `delivered`, `read` or `failed` monotonically; an out-of-order status never moves a message backwards.

### 5. Windows and capabilities

Capabilities declare the free-reply window (WhatsApp 24 h, Instagram and Messenger 24 h, web chat while the session lives, email none). The composer shows "window closes in …" and, when closed, disables free text and offers templates where the driver supports them. The server re-checks at send time and again in the dispatcher.

### 6. Realtime

`apps/api` exposes `GET /v1/workspaces/:id/inbox/events` (SSE, session auth, permission `inbox.read`). Workers publish `{type, threadId, seq}` to Redis channel `ws:<workspaceId>:inbox`. Events carry ids only. A missed event is repaired by refetch on reconnect with `Last-Event-ID`.

### 7. Web chat specifics

- Embed: `<script src="https://<studio host>/chat/v1/<channel id>.js" async>`; the widget is served from the channel route, versioned, with no third-party calls.
- A visitor token (signed, 30-day, per channel) identifies an anonymous visitor; name, phone or email asked by the agent upgrade the identity. Origin allow-list per channel.
- Files: type and size checked, scanned (ClamAV, as in Avenor, if we add the scanner; until then image and PDF only, size 10 MB), stored in RustFS under the workspace prefix, served by short-lived signed URLs.

### 8. Secrets, logs, tests

- Provider secrets live in `workspace_secrets` (ADR-006 style), decrypted only inside the driver call. Never logged, traced, returned or put in a prompt (`CLAUDE.md` §9).
- Tests: per driver, recorded real payload fixtures (scrubbed) for parse; integration for persist-then-ack, replay → one message, out-of-order statuses, takeover cancels queued agent sends, two-tenant isolation on every new table, and a signature suite that only grows. Arabic and mixed-direction fixtures (`CLAUDE.md` §11) for message rendering, search and truncation.
- Load check before launch: 50 concurrent threads, 5 messages each, p95 receipt-to-visible under 2 s on the production host size.

## Options considered

- **Run channels inside `apps/api`.** Simpler deploy, but a webhook flood would share a process with Studio sessions. Rejected: a separate small service scales and fails alone.
- **Agents call a `send_message` tool to answer.** Rejected: it turns every reply into a tool call and breaks streaming and traces; the Bridge event path already carries replies.
- **Internal connection that uses real signed webhooks to ourselves.** Rejected: pointless HTTP, delay and a second secret.

## Consequences

- New deployable `apps/channels` in `infra/hostinger/compose.yml` and `build.sh`; Caddy routes `/hooks/*` and `/chat/*` to it.
- New packages: `packages/channels` (contract and drivers) and `packages/inbox` (cycle rules, routing, dispatch checks, pure and table-tested at ≥ 90% coverage like the engine).
- Deploy order matters: the migration, then `apps/channels`, then API and worker.
- Meta, Instagram and Messenger onboarding need the Meta app and business verification. Starting those now costs nothing and takes weeks; it is Eyad's to start.
