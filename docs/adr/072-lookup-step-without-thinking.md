# ADR-072 — Faster search answers: the lookup step does not think, and a slow reranker is not waited on

Status: proposed (Eyad, 2026-11-30: "أيوه، امشي باقتراحك") · Date: 2026-11-30 · Amends: ADR-065 · Keeps: ADR-068

## Context

Eyad compared Majed's reply times with enterprise agents. Salesforce reports Agentforce going from about
20 s to about 2.3 s per reply. Intercom's streaming alone cut about 6 s of perceived wait. Majed's
search answers took 13–19 s on the live demo, and the first word arrived only after about 10–13 s.

The production trace for 2026-11-30 (`trace_spans`, bot `bot_01m8mh0n55v9kw5mxbf9sz6g2k`) shows where
the time goes in a search answer:

| Question | Step 1 (writes the lookup) | KB search | Step 2 until first word | First word | Total |
|---|---|---|---|---|---|
| تفاصيل عن سي اف ام | terra `low`, TTFT 8.3 s | 2.8 s | 1.9 s | ≈ 13 s | 18.4 s |
| مهندس كهرباء حديث التخرج | terra `low`, TTFT 4.4 s | 3.9 s | 1.3 s | ≈ 10 s | 15.7 s |
| كهرباء تحت 5000 جنيه | terra `low`, TTFT 8.1 s | — | 2.8 s | ≈ 12 s | 12.5 s |
| CFM, new conversation | luna `none`, TTFT 0.9 s | 3.1 s | 1.3 s | ≈ 6 s | 12.7 s |

Step 1 usually writes one line of code, a table query or a KB search. It still spends 4–8 s on hidden
reasoning. The reason is ADR-065's rule "from the customer's third message, think at `low`". It made
every first call of a turn think, including the calls that only fetch.

That rule was the fix for one failure. A mechanical engineer's "ميكانيكا" got a CFM recommendation,
because the step that chose what to look up did not weigh his field against his goal. Taking the
rule away without a replacement would bring that failure back.

## Options

1. **Keep ADR-065 as it is.** Safe, and every search answer keeps 4–8 s of thinking before the lookup.
2. **Search before step 1 (ADR-055 `autoSearch` on Majed).** Adds about 4 s (rewrite and search) to
   every message, including ones that need no search. Prices and pictures still come from the courses
   table, so most course answers still need a second step. Small gain.
3. **Fetch without thinking; move the judgement to the step that sees the data.** *(Recommended.)*
   Step 2 already thinks at `low` (ADR-065 `afterData`). It gets a fixed line that tells it to check
   that the data fits what the customer said, and to fetch again if it does not.

## Decision

Use option 3.

- `effortFor` (`packages/autonomy/src/reasoning.ts`) no longer returns `low` just because the customer
  has sent three or more messages. With `auto`, an iteration thinks at `low` when any of these holds:
  - it answers from data fetched in this turn;
  - the latest message asks to compare, choose or be advised;
  - the latest message has ten or more words.
  Otherwise it runs at `none`.
- **The fast model keeps its old scope.** ADR-068 sends a call to `fastModel` only while the
  conversation is in its first two customer messages, as before. From the third message on, a call at
  `none` stays on the node's model, so luna does not start writing recommendations.
- **The fit check.** When a `reasoning: "auto"` node answers from data (a `run_result` or a
  `tool_resumed` in its feedback), part 5 of the prompt gets a fixed engine line: check that the data
  fits what the user told you (field, level, goal, budget, country); if it does not, fetch what fits
  in a new `run` block instead of offering what does not fit. The line is engine text, outside any
  `<data>` block. It sits in the per-iteration user block, so the system text and the prompt cache do
  not change (ADR-031 §5). `ENGINE_PROMPT_VERSION` stays 1.

### A reranker that cannot answer in time is not waited on

The same trace shows that the KB search itself takes 0.3–0.9 s. The search spans add up to 2.8–3.9 s
because of the reranker:

- Since 11:00 on 2026-11-30, every live search (about 170) missed the 2.5 s rerank deadline
  (`RERANK_DEADLINE_MS`).
- Each search then answered from the fused order, with span status `error` and
  `rerank_fallback: model_unavailable`.
- So each search waited 2.5 s for nothing, and the abandoned requests kept the CPU reranker busy.
  The deadline comment records that it took 17–25 s per search that day.

`createRerankGate` (`packages/retrieval/adapters/service.ts`) fixes the wait:

- **When the reranker misses its deadline** or answers `rate_limited`, live searches skip it at once
  for 5 minutes. They answer from the fused order, which is what they were already doing.
- **After the 5 minutes**, one background probe tries the reranker. No search waits for it.
  - If the probe answers within the deadline, searches use the reranker again.
  - If not, the reranker stays skipped for another 5 minutes.
- **Scope.** The state is per process and per model.
- **Visibility.** A skipped rerank is recorded on the search's span as `rerank_skipped: …`, apart from
  `rerank_fallback: …`, so it is never silent (ADR-043 §4).
- **What it does not change.** A wrong key or a bug still fails the search, as before.

This changes no results: since 11:00 every search was already answered from the fused order. It
does not fix the reranker. A reranker that answers in time needs a faster host (a GPU or a hosted
rerank model). That is a cost decision for Eyad and is not taken here.

## Consequences

- **Expected effect** (from the trace above):
  - step 1 goes from a 4–8 s first token to about 1–1.5 s;
  - the search goes from about 3 s to under 1 s;
  - the first word of a search answer moves from about 10–13 s to about 4–6 s;
  - the total moves from about 13–19 s to about 7–11 s.
- **The risk** is the ADR-065 failure. The fetch may be poorly chosen, and step 2 may accept data that
  does not fit. The fit check costs one more lookup only when that happens.
- **Measurement.** ADR-056 asks for a before/after measurement. It is run on the live bot with
  `tools/pilot/engosoft/acceptance.ts`. A separate case replays the mechanical-engineer conversation.
  The PR reports:
  - pass counts;
  - first-word and total times;
  - the effort and model of each call.
- **No contract change.** `reasoning: "auto"` keeps its name and meaning: think only where a reply
  needs judgement. Only where that judgement happens moves.
