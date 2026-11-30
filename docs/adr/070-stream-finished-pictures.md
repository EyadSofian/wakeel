# ADR-070 — Send a picture to the page as soon as the model has written it

Status: proposed (from the Engosoft demo, 2026-11-30; Eyad reported that the course picture appears "a very long time" after the text) · Date: 2026-11-30 · Task: 15.7 (Engosoft agent MVP)

## Context

On the demo page a course answer is a picture, the course details and a choice. The text streams word by word (ADR-062), but the picture showed up only at the very end, and then above the text the visitor was already reading, so the page jumped.

Measured on production the same evening ("تفاصيل عن سي اف ام", conversation `conv_01m8pz55rhrzdh8s088czcevy1`):

| What | When, from sending |
|---|---|
| first words of the answer | 1.6 s |
| the picture's `message.created` | 17.5 s, with the rest of the reply |

Three causes, in order of weight:

1. **Messages are delivered when the step ends.** Only text and choice questions stream (ADR-062, ADR-066). A picture is a whole message, sent with `message.created` after the model's reply is finished, validated and committed.
2. **The model writes the picture last.** Majed's instructions say "Course picture after a course pitch", so the `:::say image` line comes after ~1,000 characters of details.
3. **The picture's host is unreliable.** `engosoft.com/web/image/…/image_512` is small (10 KB WebP, 0.3 s), but about one TCP connection in six to it hung for 20–40 s in repeated tests (from inside and outside the sandbox).

## Options

1. **Send messages as they complete, not at step end.** A step is one transaction and must be safe to run again (architecture §4); a message delivered before the step commits could be delivered twice or for a reply that is then rejected. Rejected.
2. **Move the picture in the UI only.** The page already shows pictures first (PR #188); it cannot show a picture whose address it does not have yet.
3. **Stream a finished picture as a delta** *(chosen)*, together with instructions that put the picture first.

## Decision

- **`message.delta` may carry `image`** (`{ url, alt? }`, the image message's own `url` and `alt` schemas). It is set when the model's `:::say image` message is complete and has passed the message checks; `text` is its caption, `index` and `key` are the message's as for text. It is still SSE only, ephemeral, best-effort, and replaced by the `message.created` that follows, exactly as text deltas are. A rejected reply drops it with the attempt.
- **The engine** sends it from the protocol reader's `say` events while the model streams, so it does not depend on chunk boundaries. The worker's delta publisher sends it at once (a new key always flushes).
- **Clients** (`@wakeel/ui` transcript, the demo page and the Studio emulator) show such a partial as the picture it will be, through `partialPayload`, and the demo page orders it first like a finished picture.
- **The page loads pictures well:** in the chat look a bot picture loads eagerly, keeps a placeholder height until it arrives, and is asked for once more on a fresh request if it fails; a second failure leaves the frame out. The demo page opens a connection to the picture host when a message is sent.
- **Instructions:** a bot that shows a picture with an answer should write the picture line first. For Majed this is a change to the node's instructions, made in the Studio, not here.

## Consequences

- With the picture first, a local replay of the production reply through the real protocol reader shows the picture at 2.6 s instead of 8.5 s; with the picture last it still arrives 1.6 s earlier. In production the gain is larger, since the step also commits and writes its trace before `message.created`.
- Additive contract change: `image` is optional, old clients ignore it and still get the picture from `message.created`.
- The streamed picture's address has passed the same message schema as the final message (`http(s)` only). Nothing new is fetched by the server.
- Webhooks are unchanged; they never see deltas.
