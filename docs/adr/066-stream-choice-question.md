# ADR-066 — Stream a choice message's question as it is written

Status: proposed (Eyad asked on 2026-11-30 for the waiting time on simple replies, the name and the field, to feel shorter) · Date: 2026-11-30 · Amends: ADR-062 "Only text messages"

## Context

ADR-062 streams only the body of a `:::say text` message. Majed asks most of its discovery questions as a `choice`: buttons for the field or the goal, and one line of text under them. The production trace for `conv_01m8pb9p9ez6qcx7q9d08sjzjp` (2026-11-30) shows what that means:

| Turn | Model call | Reply |
|---|---|---|
| "اياد" | 2.7 s | `:::say choice {…4 options…}` then "تشرفنا يا باشمهندس إياد. في أي مجال…" |
| "ميكانيكا" | 2.8 s | `:::say choice {…4 options…}` then "وما هدفك الأقرب الآن…" |

Because a choice does not stream, the customer sees the three dots for the whole call. The question is ordinary text, and the options line comes first, so the question could start appearing about one second into the call.

## Options

1. **Keep ADR-062 as is.** The customer waits for the whole reply on every discovery question.
2. **Stream a choice's body, the question, once its header line is complete** *(recommended)*. The buttons arrive with the validated `message.created`, which replaces the partial bubble as it does for text.
3. **Change the protocol so the question comes before the options.** This would put the first words earlier still, but it changes protocol v1, its parser and every prompt. The gain over option 2 is the time it takes to write about 60 tokens.

## Decision

Use option 2.

- `partial()` in the v1 reader returns the body of a `say` whose type is `text` or `choice`. Nothing else streams. The header (the options JSON), directives, code and exit data still never stream.
- The `message.delta` event, its rate, its key and the client behaviour are unchanged. The partial question renders as a bot text bubble, and the final choice message replaces it with the same text and its buttons.
- If the validator rejects the choice (too many options, a label that is too long), the partial question is dropped when the turn completes, as ADR-062 already allows for text.

## Consequences

- No contract change: `message.delta` already carries any message's text.
- For a moment the question shows without its buttons, and then they appear under it. That is the same order as a person typing a question and then offering options.
- Text-only bodies of other types (a card's description, a carousel) still do not stream. They are short, and their structure matters more than their first words.
