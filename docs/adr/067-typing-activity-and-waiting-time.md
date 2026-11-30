# ADR-067 — Say what the bot is doing while it types, and how long the reply took

Status: proposed (Eyad asked for both on 2026-11-30: words in place of the dots, "like Claude writes", and the time each reply took shown under it) · Date: 2026-11-30 · Amends: ADR-062 (the delta channel), design system §5.3 (typing indicator)

## Context

While a turn runs, the chat shows three dots and nothing else. A certificate recommendation takes 20–30 s, most of it in two or three model calls and a table lookup. To the customer, a long wait with no explanation looks like the bot is stuck. Claude and other assistants show short status words while they work ("Thinking…", "Searching…"). Eyad wants the same, and also wants to see how long each reply took, so speed changes can be judged in the chat itself.

The engine already knows what it is doing at each moment: a model call is starting, code that calls tools is about to run, or the automatic knowledge search is running. `typing` only says on or off.

## Options

1. **Words picked by elapsed time on the client** ("Thinking…" for 3 s, then "Searching…"). This needs no server change, but the words would often be false, for example "Searching…" on a reply that never searched. Rejected.
2. **An optional `activity` on `typing`, sent over the existing SSE delta channel** *(recommended)*. The words are true, the change is small, and webhooks are untouched.
3. **A new Bridge event type, stored in the outbox.** Every status change would be a row and a webhook delivery. Webhook receivers such as Chatwoot cannot show it anyway. Rejected.

## Decision

### Activity

- `TypingEvent.data` gains `activity?: "thinking" | "looking_up"`.
- The Autonomous Node engine reports it through a new optional port, `activity()`:
  - `thinking` as each model call starts;
  - `looking_up` before the automatic search (ADR-055) and before running code that calls `tools.…`. Code that only writes variables does not count as looking something up.
- The worker publishes each change at once, without throttling and only when it differs from the last one, on the conversation's delta channel (ADR-062), as `{ kind: "activity", turnId, activity }`.
- The API's SSE handler writes it as an ephemeral `typing` frame, `state: "on"`, with the activity, for the request's turn only.
- It is never stored. Webhook deliveries, `TurnResult.events` and polling never carry it.
- `@wakeel/ui`'s transcript keeps the latest activity for the running turn. A `typing` event without an activity keeps the previous one. The activity clears when the turn ends or a new turn starts.
- `TypingIndicator` takes optional `words`, shown beside the dots and swapped in place without animation. With reduced motion, the words replace "Typing…".
- Before any activity arrives, the client shows the thinking words. A turn on an Autonomous Node starts with a model call, so that is what is true at that point.
- **Demo copy:**
  - customer mode: "يفكّر…", then "يراجع الدورات…";
  - team mode: "يجمع البيانات…" while looking things up.
  - The header's status line uses the same words.

### Waiting time

- `startTurn(t, now)` and `applyEvent(t, event, now)` take an optional client clock. With it, the turn's footer entry gets `waited: { firstMs?, totalMs }`:
  - `firstMs` is from sending until the first words (a partial or a whole message);
  - `totalMs` is from sending until `turn.completed`.
- This is the time the person actually waited: the queue, the network and the stream are included. The server's `durationMs` stays as it was.
- The demo shows it under the reply: "بدأ الرد بعد ١٫١ ث · اكتمل في ٣٫٢ ث", or "ردّ في ٢٫٩ ث" when the two are within half a second.
- A conversation restored from the browser's history, or a turn followed after a dropped stream, has no client timing. It shows no line rather than a wrong one.

## Consequences

- Contract change:
  - `activity` is optional in `packages/contracts/src/event.ts`, `docs/04-contracts/event.ts` and the Bridge OpenAPI file;
  - the agreement test covers it;
  - existing clients ignore it.
- Status words appear only on SSE connections: the demo, the Studio emulator and any SSE client. That is where someone is watching.
- The tool name is never shown to the customer. The client maps the two generic activities to its own words, so builder identifiers such as `courses` or `searchKnowledge` never leak.
- The waiting-time line is visible to every visitor of the demo page. If Engosoft does not want customers to see it, the switch is one prop in the demo.
