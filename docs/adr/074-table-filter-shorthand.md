# ADR-074 — Table filters read a bare value as equality

Status: proposed (Eyad, 2026-12-01: enterprise quality for the Engosoft bot) · Date: 2026-12-01 · Amends: the filter AST in `04-contracts/table.ts` (ADR-047)

## Context

A table filter condition must be an operator object: `{ code: { eq: "861" } }`. Models write the shorthand used by most query libraries first: `{ code: "861" }`. In production (Engosoft bot, 12 hours to 2026-12-01) 162 of 332 `courses` tool calls failed this way. Each failure costs a full extra model call (about 2.4 s at p50) and sometimes ends the turn without the data.

The error already names the expected shape, so the model usually succeeds on the second try. The second try is the waste.

## Options

1. **Keep rejecting, improve the error.** Already done; it still costs the extra call.
2. **Read the unambiguous shorthand** *(chosen)*. A bare scalar can only mean equality, an array can only mean "one of" and `null` can only mean "is null".
3. **Teach the shape in the prompt.** It lowers the rate, does not end it, and adds tokens to every call.

## Decision

- In `makeFilter` (contracts) and in the SQL compiler (`packages/db/src/tables/filter.ts`), a column condition that is not an object becomes an operator object: scalar → `{ eq }`, array → `{ in }` (with the existing 200-value limit), `null` → `{ isNull: true }`.
- Objects are read as before, so operator objects, their validation and their errors do not change.
- `and`, `or` and `not` stay combinators; they are never read as column shorthand.
- Every surface that uses the filter AST (API, cards, code, tools) accepts the shorthand.

## Consequences

- About half of the Engosoft bot's table calls stop failing, removing one model call from each of those turns.
- Stored definitions are unaffected: the parser only widens what it accepts.
- The shorthand has a single meaning, so no query changes meaning.
