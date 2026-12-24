# ADR-131: Keep a live agent's instructions cached for 12 hours, and price cached tokens as billed

**Status:** accepted · Date: 2026-12-24 · Extends: ADR-010 (model registry), ADR-079 (agents on LangGraph), ADR-110 §4 (fast model for small talk)

**Owner decision:** Eyad, 2026-12-24: reply cost for Majed is too high; reduce it without losing accuracy, then merge and deploy.

## Context

Majed's instructions and tools are about 8,900 tokens and go with every model call. In 49 production test calls to `gpt-6.1-terra` (2026-12-18 to 12-22), 77% of the input tokens were read from OpenAI's cache.

Two things were wrong:

1. The registry had no cached price for terra, so cached tokens were recorded at the full input price: $1.00 per million instead of $0.05. Recorded cost was about 2.5 times the real cost.
2. OpenAI guarantees a cached prefix for only 30 minutes. In Fahd's live traffic every call within 5 minutes of the last one hit the cache, 3 of 7 missed after 5 to 60 minutes, and 11 of 12 missed after an hour. Each miss writes the whole prefix again at 1.25 times the input price.

## Options

- **A. Shorten the instructions or move the course index to search.** Cached reads are the cheapest part of a call, so this saves little, and it adds a search hop and a way to miss a course. Rejected.
- **B. Send more messages to the fast model.** It invented courses and prices on 2026-12-01. Rejected.
- **C. Keep the fixed part of the prompt cached for 12 hours (chosen).** The model, instructions, tools and text stay the same.
- **D. Explicit marks only, so new text is never written to the cache.** Saves 25% on new text, but calls after a tool result would read it again at full price. About even, so not done.

## Decision

1. The system message has two blocks: everything that is the same on every call, then the date. The text is unchanged.
2. `packages/llm` marks the end of the first block with a 12-hour cache breakpoint, for models whose registry entry has `cache12h`. The rest of the call keeps OpenAI's 30-minute default.
3. Only live conversations ask for it. A Studio test is one sitting, which 30 minutes covers.
4. The registry holds OpenAI's cached-read, 30-minute write and 12-hour write prices, read from its price page on 2026-12-24. Usage records say how many tokens were written for 12 hours.
5. The first message of a conversation always goes to the agent's own model, even when it is only a greeting. The fast model answers small talk from the second message on. Asked to open a conversation, `gpt-6-luna` left out Majed's name and buttons in most runs; `gpt-6.1-terra` kept them in every run, at the same measured cost per reply.

## Consequences

- A 12-hour write costs $2.50 per million instead of $1.25. It pays for itself when an agent would otherwise miss more than twice in 12 hours. For an agent with fewer messages the extra is at most one write per 12 hours: about $0.70 a month for a prompt of Majed's size.
- Publishing new instructions or tools starts a new cache entry, as before.
- Costs recorded before this change stay as they were and overstate OpenAI's bill.
- Nothing that changes between calls may go in the first block. A test holds this.
