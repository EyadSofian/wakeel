# ADR-068 — A fast model for replies that need no judgement

Status: proposed (Eyad, 2026-11-30: "luna 6 could do the greeting and things like that, see and tell me") · Date: 2026-11-30 · Extends: ADR-065

## Context

After ADR-065, Majed's greetings, names and short answers already run without reasoning, yet they are still slow. The production trace (2026-11-27 to 11-30, `trace_spans`, `llm.call`) shows why:

| Model | Purpose | Effort | Calls | p50 | Mean output | Mean input |
|---|---|---|---|---|---|---|
| gpt-6.1-terra | autonomy | none | 866 | 2.3 s | 85 tokens | 6,313 tokens |
| gpt-6.1-terra | autonomy | low | 18 | 6.6 s | 253 tokens | 5,562 tokens |
| gpt-6-luna | rewrite | — | 19 | 0.8 s | 22 tokens | 354 tokens |

A greeting costs one terra call, about 2.3 s, for about 85 tokens. Luna is the bot's utility model. Its calls in the trace are much smaller, so 0.8 s is not a like-for-like figure, but it is a different class of speed.

There are two risks with a small model:

1. **It invents facts.** For example, it answers a price or a duration without searching.
2. **It breaks the reply protocol** (directives).

## Options

1. **Keep one model per node.** Safe, but greetings keep costing a terra call.
2. **A fast model for the first call of a turn when ADR-065 picks effort `none`** *(recommended)*. The engine already decides, per call and at no cost, whether the reply needs judgement. The fast model gets only calls that ADR-065 already treats as needing no thought.
3. **A router model that decides per message.** This adds a model call to every reply. ADR-065 rejected it for the same reason.
4. **A fixed greeting with no model.** Instant, but it breaks a first message that is already a question ("السلام عليكم، بكام PMP؟").

## Decision

Use option 2.

- `AutonomousNode.fastModel?: ModelRef`. It applies only with `reasoning: "auto"`.
- A call goes to `fastModel` only when all three hold:
  1. ADR-065 resolves its effort to `none`;
  2. it is the turn's first model call (`memory.iteration === 1`);
  3. `fastModel` is set.
- Every other call uses the node's model:
  - a call composed from search or tool results;
  - a retry after a rejected reply or failed code;
  - a call that needs judgement.
- **Why this guards against invented facts.** If the fast model decides to look something up, its code runs, and the next call, which composes the answer from the data, is on the main model. If it answers a fact without searching, that is the risk that remains, and it must be measured before this is switched on.
- The trace already records the model on each `llm.call`, so it shows which replies the fast model wrote.
- **Studio.** A "Fast model" picker appears under Thinking when Thinking is Automatic.
- **Engosoft builder.** `--fast-model openai:gpt-6-luna`.

## Consequences

- Contract change: `fastModel` is optional in `packages/contracts/src/node.ts` and `docs/04-contracts/node.ts`. Published bots do not change.
- The fast model has its own prompt cache. Its first call after a deploy pays for the uncached prompt.
- **Not measured yet, so not switched on for Majed.** ADR-056 asks for a before and after on the Majed acceptance set (`tools/pilot/engosoft/acceptance.ts`), run against the deployed bot with the fast model set:
  - protocol errors on the fast model's calls;
  - first-word time (`ttftMs`, recorded since this stack's earlier PR);
  - any reply that states a fact with no lookup in the same turn.
- If luna breaks the protocol often, each break costs a retry on terra and makes the reply slower. The trace shows it as `protocol_error`, followed by a terra iteration.
