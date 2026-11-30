# ADR-065 — Adaptive reasoning effort: think only where a reply needs judgement

Status: proposed · Date: 2026-11-30 · Extends: ADR-058 §2

## Context

ADR-058 gave the Autonomous Node one fixed `reasoning` effort. The Engosoft bot (Majed) runs
`gpt-6.1-terra` with `reasoning: "none"` so replies start fast. On 2026-11-30 Eyad tested it as a
mechanical engineer with five years of experience who wants a professional certificate
(conversation `conv_01m8p50kp9vpvza560x1zztebn`). The trace shows the failure:

- Every `llm.call` was sent with effort `none`.
- When he answered "ميكانيكا", iteration 1 went straight to code searching for CFM (facility
  management), with no step that weighed his field against his goal.
- The reply recommended CFM under "if your work is in facility management", which ignores the
  field he had just given.

A higher fixed effort would fix the judgement and slow every reply, greetings included. Eyad
asked for reasoning to be used "wisely, not on every message", at a reasonable speed.

### What others do

- **LangGraph routing.** A classify node writes an effort or execution mode into the graph state.
  Conditional edges then pick the model or the reasoning setting for the next step. The routing
  decision sits behind a testable interface.
  [Routing](https://dosimpact.github.io/docs/g-da/ai/7-7-langgraph/agentic-pattern/chapter-02-routing),
  [resource-aware optimisation](https://dosimpact.github.io/docs/g-da/ai/7-7-langgraph/agentic-pattern/chapter-16-resource-aware-optimization).
- **ARES** (arXiv 2603.07915, March 2026, unreviewed). A small router model picks the effort for
  each step of an agent task. The paper reports far fewer tokens than always using high effort, with
  task performance kept. [Paper](https://arxiv.org/html/2603.07915).
- **OpenAI's guidance.** For latency-sensitive work, start at `low` and drop to `none` only if
  needed. Users report that low effort sometimes skips a needed tool call, so it has to be checked
  with evals. [Reasoning guide](https://developers.openai.com/api/docs/guides/reasoning),
  [deployment checklist](https://developers.openai.com/api/docs/guides/deployment-checklist).
- **Agent Skills** (Anthropic). Progressive disclosure: only a short description of each skill is
  always in context, and the body loads when a task needs it. The same idea applies to effort:
  spend it when the step calls for it.
  [Engineering post](https://www.anthropic.com/engineering/equipping-agents-for-the-real-world-with-agent-skills).

LangChain and LangGraph themselves stay out (2026-11-17 ruling): the engine already has the step
loop and a state object, so the router is one pure function in it.

## Options

1. **Keep one fixed effort per node.** Either fast and careless, or careful and slow everywhere.
2. **A router model per iteration (ARES).** Best in principle. But it adds a model call before
   every model call, which is up to 600 ms on the ADR-058 budget, and it needs training data we do
   not have yet.
3. **A rule-based router in the engine, as a new setting `auto`.** *(Recommended.)* It is pure and
   costs no time to decide. It is tested by table, and it can be replaced by option 2 later behind
   the same function.

## Decision

Use option 3.

- `AutonomousNode.reasoning` accepts `"auto"` in addition to the ADR-058 values. Unset and the fixed
  values behave exactly as before.
- With `auto`, `effortFor()` (`packages/autonomy/src/reasoning.ts`) chooses each iteration's effort:
  - **`low`** when any of these holds:
    - the model is answering from search or tool results it asked for in this turn;
    - the customer has sent three or more messages, so the reply is usually a recommendation;
    - the latest message asks to compare, choose or be advised (Arabic, Egyptian and Gulf dialect,
      English);
    - the latest message has ten or more words.
  - **`none`** otherwise: greetings, names and short discovery answers early on.
- `auto` never asks for more than `low`. A node that needs more sets the effort explicitly.
- The trace already records the requested and sent effort on each `llm.call` (ADR-058). So a
  reviewer can see which iterations thought and what that cost in reasoning tokens and time.

## Consequences

- Contract change: `reasoning` gains `"auto"` in `packages/contracts/src/node.ts` and
  `docs/04-contracts/node.ts`. The model layer never receives `auto`: the engine resolves it
  before the call.
- The Engosoft builder accepts `--reasoning auto`. The bot changes only when it is rebuilt and
  republished with it.
- **Not measured yet.** ADR-056 asks for a before/after measurement on the Majed acceptance set:
  answer quality, time to first token, reasoning tokens. That needs the model keys, which are on
  production, not on this Mac. Until that run, `auto` is available but not switched on for Majed.
- Thresholds (three messages, ten words, the keyword list) are a first guess from the Majed
  conversations. The acceptance report should show where they think needlessly or miss a judgement.
  Tune them there, not by feel.
- The Studio's effort picker (ADR-058) gets an "Automatic" option when that screen is built.
