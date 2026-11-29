# ADR-063 — Reading an answer that lacks its `:::say` line, and keeping the data a rejected reply answered

Status: proposed (from the Engosoft pilot's traces, 2026-11-29; Eyad asked for the bot to work reliably and allowed reading the production database to find out why it did not) · Date: 2026-11-30 · Task: 15.7 (Engosoft agent MVP)

## Context

Production traces of the Engosoft pilot (46 turns, 125 Autonomous Node iterations, `gpt-6.1-sol`) show that the most common failure is not a wrong answer. In 35 iterations, as many as the replies that were accepted, the model wrote a complete, correct answer (a Markdown table of figures from a tool) followed by `:::exit listen`, but without the `:::say text` line above it. Architecture §6.2 recovers a reply with *no* directives as `:::say text` + `:::exit listen`; a reply with text before its first directive is a protocol error (`text_before_directive`).

The error then feeds a loop. The feedback for the next iteration holds only the protocol error, so the tool result the answer was built from is gone; the model calls the same tool again, answers again without the line, and after six rounds the node fails with `autonomy_loop_exceeded` (12 iterations in 55–84 s). The user sees "something went wrong" in place of an answer the model had already written.

## Options

1. **Instructions only:** tell the model, in the bot's instructions, to start every answer with `:::say text`. Cheap, but it lowers the rate rather than ending it, every bot needs it, and the loop stays.
2. **Read text before an exit as a say, and keep the data on rejection** *(chosen)*.
3. **Native tool calling** (the second protocol §6.6 allows for). A large change for one recurring omission.

## Decision

- **Recovery.** In a `conversational` node, text before the first directive *when that directive is `:::exit`* is read as one `:::say text` message, followed by the exit. The reply is flagged `protocol_recovered` in the trace, as the §6.2 recovery already is. Text before `:::say` or `:::run`, and any text before a directive in a non-conversational node, stay `text_before_directive`: text before code is the model thinking aloud and is not for the user.
- **Streaming (ADR-062).** In a conversational node, text before any directive streams as message 0 while it is written, since it is most likely such an answer. If `:::run` follows instead, the reply is rejected and the client drops that partial text with the attempt.
- **The turn's results stay in view.** Within one turn, each iteration's feedback keeps the `run_result` and `tool_resumed` items of earlier iterations, newest last, as long as they fit in `TURN_RESULTS_MAX_CHARS` (36,000 characters, about three full results); the oldest go first. This holds after a rejected reply too. Errors are not carried forward. A new user message starts with empty feedback, and leaving the node (an exit) clears it as before. Added after the first production run of this ADR: with only the last result visible, the model searched "Revit", then "AutoCAD", then "Revit" again, twelve times, until the turn timed out.

## Consequences

- A whole class of failed turns becomes answered turns, with no change to valid replies.
- The recovered text is validated exactly like a `:::say text` (length, citations), so nothing unvalidated reaches the user.
- The protocol evals (`packages/autonomy/evals`) count `protocol_recovered` separately; a model that relies on it heavily should still be marked "experimental" there.
- Feedback after a rejection can be larger by one tool result (at most `RUN_RESULT_MAX_CHARS`), which was already in the previous prompt.
