# ADR-071 — Reading a lone `:::`, a punctuated `:::end`, and a reply that ends on a question without its exit

Status: proposed (from the Engosoft production trace, 2026-11-30; the fast model's rejected replies each cost a second call on the main model before the customer sees anything) · Date: 2026-11-30 · Task: 15.7 (Engosoft agent MVP) · Extends: ADR-063, ADR-069

## Context

Since ADR-068, Majed's simple first replies run on the fast model `gpt-6-luna`. A reply the reader rejects (`protocol_error`) is asked again on `gpt-6.1-terra`, which adds about 2 s before the customer sees the answer.

Production `trace_spans` (`autonomy.iteration` joined to its `llm.call`), 2026-11-30 15:41–20:19 UTC:

| Model | Autonomy calls | `protocol_error` |
|---|---|---|
| `gpt-6-luna` | 17 | 3 (18%) |
| `gpt-6.1-terra` (all time) | 1,002 | 21 (2%), all `text_before_directive`; `main` accepts 19 of them since ADR-069, and the other 2 are text before `:::run` |

The three luna rejections:

1. **Empty `:::run` after a say** (`turn_01m8phwvvhf0he6dzfj3x9b3ck`). Already accepted on `main` since PR #187.
2. **No exit** (`turn_01m8pjs04qk6vkjq418qz5qsxa`). An answer, then `:::choice {…}` and its question, then nothing. ADR-069 now reads the text and the shorthand, but the reply has no `:::run` or `:::exit`, so it is still rejected as `no_action`.
3. **A lone `:::` line** (`turn_01m8pz6x2d9sh3n797bmna7phr`). The model wrote the marker alone after a text body, like the closing fence of a Markdown container, then the next `:::say`. Rejected as `unknown_directive`:

```
:::say text
بالطبع. شهادة **CFM** موجهة لمتخصصي إدارة المرافق، … هل تعمل أو تستهدف مجال إدارة المرافق؟
:::
:::say choice {"options":[…]}
اختر ما يناسبك، وسأوجّهك للتفاصيل الأنسب.
:::exit listen
:::end
```

A fourth shape, **`:::end.`** with a full stop (and once `:::end. مفتاح? `), was rejected 5 times between 2026-11-29 and 11-30. All 5 were `gpt-6.1-sol`, which no longer answers the chat; neither luna nor terra has written it. It is included because it is the same kind of slip and costs nothing to read.

## Options

For each shape:

1. **A prompt line.** The engine prompt already says both rules: directives are "each on its own line" and the body "is sent as soon as the next directive starts"; "Every reply ends with a `:::run` block or an `:::exit`, then `:::end`. To wait for the user's answer, use `:::exit listen`." The fast model wrote these replies with those lines in front of it. A further line would change part 1 of the prompt for every bot and model. That resets every cached prefix (`ENGINE_PROMPT_VERSION`), and terra does not make these mistakes. As ADR-069 found, a stronger line lowers the rate but does not end it.
2. **Reject, as now.** Each rejection costs a terra call (~2 s). The words of the first message have often already streamed (ADR-062).
3. **Read what the model plainly meant** *(chosen, for all three)*, within limits that keep a reply that is genuinely unclear a protocol error.

## Decision

- **Lone marker.** A line that is only the marker, with optional trailing spaces, ends the `:::say` or `:::run` block above it. The say is validated and sent at once. Non-blank text after it is a text message of its own, as after a glued question (ADR-069). The order rules still apply, so text after a closed `:::run` is `say_after_run`. After an exit, or before any directive, a lone marker adds nothing and is skipped. Text after an exit is still `exit_body`. A marker at the end of a line of text (`Ratio 1:::`) stays text.
- **Punctuated end.** `:::end` followed by anything other than a letter, digit, `_` or space (`:::end.`, `:::end!`, `:::end. مفتاح?`) is `:::end`. Everything after `:::end` is already ignored. `:::endless` and `:::endم` stay `unknown_directive`, and so does punctuation after the other keywords (`:::exit. listen`).
- **A reply that ends on a question.** In a conversational node, a reply that finished normally and sent messages, but has no `:::run` and no `:::exit`, is read as `:::exit listen` when its last message asks the user something:
  - a `choice` or `dropdown`, whose buttons wait for a tap; or
  - a `text` that ends with a question mark (`?` or `؟`), allowing closing emphasis, spaces and emoji (`…الأنسب؟🌟`).

  A reply that ends on a statement ("دقيقة أتحقق لك من السعر.") most likely meant to run code next. It stays `no_action`, so the retry is what gets it to run. A non-conversational node, and a reply cut off by the length limit, are unchanged.
- `endsWithQuestion` (shared with ADR-069's glued question) now also skips trailing emoji.
- Every reply read this way is marked `recovered`, so the trace and the adherence evals count it, as in ADR-063 and ADR-069.

## Measurement

Every stored reply was replayed through the reader before and after this change, with every message type, handoff and the test exits allowed. That is 1,535 production `autonomy.iteration` responses (all models, 2026-11-16 to 11-30) and 720 responses in the stored adherence reports (`packages/autonomy/evals/reports`).

- **7 change, all from rejected to accepted:** luna's two remaining rejections above, and Sol's five `:::end.`.
- **No reply that was accepted before reads differently.** Same messages, same exit, same run.
- **Of luna's 3 rejections in the window, none is rejected now:** one by PR #187, two by this change.

This replay counts what the reader accepts, not answer quality. The ADR-068 gate (protocol errors on the fast model's calls in production) should be read again after a deploy.

## Not changed: which messages the fast model gets

"تفاصيل عن سي اف ام" (turn 3) went to luna as ADR-068 says: it was the turn's first call, the customer's second message, four words, and no judgement keyword, so ADR-065 chose effort `none`. The message asks for course facts. ADR-068 relies on the fast model choosing to look them up. In this turn it did not: it described CFM from memory, broke the protocol, and terra's retry searched. In a later conversation at 20:19 UTC, luna answered the same message with a search, as intended. Whether questions of fact ("تفاصيل", "سعر", "بكام", "مدة", "مواعيد") should skip the fast model is a change to ADR-068. It needs its own measurement, so it is left out of this ADR.

## Consequences

- A fast-model reply with these slips reaches the customer with no second model call. On the 2026-11-30 window, that is two fewer terra retries out of 17 luna calls.
- The protocol is slightly more lenient. Message schemas, the node's message types and exits, the order rules, and the cut-off rule are checked as before. An unknown directive is still rejected, and so is a reply that ends on a statement without an action.
- One existing case asserted the old behaviour (a lone marker was `unknown_directive`). It now asserts the new one.
- The trace log for any recovered reply still reads "the reply's text had no :::say line and was sent as text" (`packages/autonomy/src/engine.ts`). That wording has been too narrow since ADR-069 and is left for a separate change.
