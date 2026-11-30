# ADR-062 — Streaming the bot's reply text while the model writes it

Status: proposed (Eyad asked for it in chat on 2026-11-29: the text should appear word after word while the bot writes, not all at once at the end; this ADR records how) · Date: 2026-11-29 · Task: 15.7 (Engosoft agent MVP)

## Context

An Autonomous Node reply reaches the user only when the model has finished the whole reply: `packages/autonomy` reads the stream line by line and validates each `:::say` as it closes (architecture §6.3 says "emit to outbox immediately"), but the engine collects the messages and the worker writes them to the outbox at the end of the step. A long answer (a report with figures, a course outline) takes 20–60 s of model writing on top of the tool calls, and the user stares at three dots the whole time. Eyad wants long answers, so the wait grows with exactly the answers he cares about.

The Bridge has no event that carries part of a message. `message.created` is ordered, stored, signed and retried; it is the wrong vehicle for text that changes ten times a second.

## Options

1. **Emit each `:::say` as soon as it is validated** (what §6.3 already describes). Better for replies with several messages, but a single long message still arrives at the end.
2. **A partial-text event over SSE only** *(chosen)*. While a `:::say text` block is being written, the worker sends an ephemeral `message.delta` event with the text so far. The final `message.created` replaces it.
3. **Token deltas stored in the outbox.** Every delta would become a row, a webhook delivery and a retry; webhook receivers (Chatwoot, n8n) cannot edit a sent message anyway. No.

## Decision

- **Event.** `message.delta` joins `BridgeEvent`: `ephemeral: true`, no `seq`, `data: { key, index, text }`. `text` is the whole text of that message so far, not the new characters, so a lost or repeated frame does no harm and the client only ever replaces. `key` identifies the message being written (`<turnId>:<iteration>:<index>`); `index` is its position among this reply's messages.
- **SSE only.** It is not in `BRIDGE_EVENT_TYPES`, so a connection cannot subscribe a webhook to it, it is never stored in the outbox, and it is not in `TurnResult.events` or `?wait=` responses. Webhook, sync and polling clients see exactly what they see today.
- **Only text messages, and not the model's raw reply.** The reader emits partial text only inside a `:::say text` body (ADR-066 adds the question of a `:::say choice`). Directives, `:::run` code and exit data never stream. Citation tokens (`[[c1]]`, including a token still being written) are cut from the partial text, as they are from the final message (§6.5).
- **Rate.** The worker sends at most one delta per message every 250 ms, plus the last state before the message closes. Deltas go over Redis pub/sub (`conversation-deltas:<conversationId>`) to the API's SSE handler; no database write.
- **Final message wins.** `message.created` for the same message follows as today, validated. A client replaces the partial bubble with it. If validation rejects the message (too long, wrong type), the partial bubble is dropped when the turn completes, and the model's retry streams again. So a user may briefly see text that the validator later refuses; for plain text this is acceptable, and every rule that matters for safety (prices only through cards, no secrets in prompts) is enforced before or outside the text.
- **Clients.** `@wakeel/ui`'s transcript keeps one partial bubble per `key`, renders it like a bot text message, replaces the oldest partial bubble with each `message.created` of the turn, and drops leftovers on `turn.completed`. The Studio emulator and `apps/demo` get it through that code.

## Consequences

- `packages/contracts` gains one event type and the OpenAPI file one schema; the agreement test covers it.
- The engine gains an optional port (`partial`) that pure tests can ignore; `packages/autonomy`'s reader gains a `say_partial` event.
- A message the validator rejects can flash on screen and disappear. If that proves confusing, the fallback is option 1 alone, which needs no contract change.
- Long replies start showing within a second or two of the model starting to write, instead of after it finishes. Time spent in tool calls before the model writes is unchanged.
