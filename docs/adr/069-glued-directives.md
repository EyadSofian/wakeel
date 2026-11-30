# ADR-069 — Reading directives written at the end of a line, and `:::choice` for `:::say choice`

Status: proposed (from the Engosoft demo, 2026-11-30; Eyad reported the reply as "totally wrong" and asked for every scenario to be handled and tested) · Date: 2026-11-30 · Task: 15.7 (Engosoft agent MVP)

## Context

Since ADR-068 the Engosoft bot answers simple messages with the fast model (`gpt-6-luna`). Twice in one conversation it wrote its directives at the end of a line of text instead of on their own lines, and named the message type without `say`:

```
…تحب أعرّفك على الخيارات، أم جئت تبحث عن شيء معيّن؟:::choice {"options":[…]}
ما اسمك الكريم؟:::exit listen
```

Architecture §6.2 only reads a directive at column 0, so the reply had no directives at all and the §6.2 recovery sent all of it, the JSON of the buttons and `:::exit listen` included, to the customer as one text message. The same shape (`…بسيطة.:::exit listen`) appears in a trace from 2026-11-16 with another model.

## Options

1. **Instructions only.** The prompt already says "each on its own line, starting at column 0"; the fast model ignored it. A stronger line lowers the rate but cannot end it, and a miss still shows raw syntax to a customer.
2. **Reject the reply** with a protocol error and let the model try again. The text has already streamed (ADR-062), the retry costs a second model call, and the same model is likely to repeat it.
3. **Read what the model plainly meant** *(chosen)*.

## Decision

- **Glued directive.** A line that is not itself a directive, but contains the marker followed by a keyword (`say`, `run`, `exit`, `end`) or a message type that ends there, is read as two lines: the text before the marker, then the directive. A marker followed by anything else (`x:::ending`, `1:::2`) stays text. A line that starts with the marker is never split, so JSON with `:::` in it is safe, and code inside `:::run` is never split.
- **Glued question.** When the glued directive opens a `choice` or `dropdown` and the text before it ends with a question mark (`?` or `؟`), that text is the question of the choice. Text on the following lines is a new text message, not more of the question. Otherwise the text before it is a text message of its own and the choice takes its question from the next lines as usual.
- **Say shorthand.** A directive line that names a message type (`:::choice {…}`, `:::text`) is read as `:::say <type> …`. The node's allowed types and the message schema still apply.
- **Text before the first `:::say`** in a conversational node is a text message, as ADR-063 already decided for text before `:::exit`. That text has already streamed as message 0, so rejecting it would take back words the user has read. Text before `:::run`, and any text before a directive in a non-conversational node, stay `text_before_directive`.
- **Streaming.** While a line is written, the text shown stops at a marker, or at a trailing `:` or `::` that may grow into one, so the marker and the buttons' JSON never flash on the screen.
- Every reply read this way is marked `recovered`, so the trace and the adherence evals count it.

## Consequences

- The two production replies now reach the user as a choice with its buttons (and, for the first, the follow-up question as text), with no syntax showing.
- Well-formed replies read exactly as before; all existing protocol cases pass, except two that asserted the old behaviour and now assert the new one.
- A model that relies on this heavily still shows up as `recovered` in `evals:autonomy`; the fast-model gate of ADR-068 should count it.
- The protocol is slightly more lenient; the order rules, the node's message types and exits, and every message schema are checked as before.
