# ADR-128: Who approves an agent's writes, and what the default is

**Status:** accepted (Eyad, 2026-12-20: "موافق، ابدأ", accepting all three recommendations below)
**Date:** 2026-12-20
**Builds on:** ADR-079 (agent runtime, human approval for write tools), ADR-109 (MCP tools), ADR-110 (bound fields), ADR-115 amendment (CRM approval default `never`), ADR-120 (connector writes default `always`)
**Origin:** security finding AI-02, audit of 2026-12-19

## Context

An agent reads text it does not control: customer messages, knowledge-base passages, crawled pages and tool results. Any of these can carry a prompt injection. When the same agent also holds tools that change things, a successful injection becomes an action. Examples: a crafted passage leads the agent to call `crm_create_task` or to post through an HTTP tool. This is the usual "lethal trifecta" of untrusted input, write tools and data access. The system prompt already marks such text as data (`packages/agents/src/prompt.ts`, rule 3), but a rule in the prompt is not a control.

What the code does today (main @ `4b15560d`):

| Tool | Writes | Default `approval` | Where |
|---|---|---|---|
| `http` with POST/PUT/PATCH/DELETE | yes | `never` | `agent-spec.ts:79` (`toolBase`) |
| `mcp` (every allowed tool) | assumed yes (`tools.ts:316`) | `never` | `toolBase` |
| `crm` write actions | yes | `never` | ADR-115 amendment |
| `table` with writes | yes | `never` | `toolBase` |
| `code` | may call `fetch` through egress | `never` | `toolBase` |
| `connector` write actions | yes | `always` | `agent-spec.ts:302`, ADR-120 §2 |
| `image` | costs money | `always` | `agent-spec.ts:372` |

Two facts limit the fix:

1. **Nobody can answer an approval in a live channel.** A pending approval (`approval_required`, turn status `waiting`) can be answered only by the Studio test chat (`POST …/agent/test/:id/approval`) or by an integrator sending the `agent.approval` Bridge event. The web chat, the Inbox and the WhatsApp/Meta channels have no approver. A live conversation that reaches an `always` tool ends its turn as `waiting`, and the conversation becomes `waiting_external` (`apps/worker/src/turn/drain.ts:701`), waiting for a decision that no live surface can give. This is why ADR-115 chose `never` for CRM writes. Connector writes default to `always` under ADR-120, so they hit the same wall in live channels. Not yet traced: what a further customer message does to the pending interrupt. It may resume, or it may stay stuck. That has to be settled with a test before step 3 below.
2. **Stored agents are explicit.** `packages/db/src/repos/agents.ts` parses every spec with zod before saving, so each stored tool already carries `approval: "never"` or `"always"`. Changing the zod default changes only tools created after the change. No live agent changes behaviour by itself.

The protections that hold already: bound fields come from the server and override the model (ADR-110). CRM tools are tied to the conversation's own contact. Writes carry an idempotency key. HTTP hosts are fixed by the builder, and the model only fills parameters.

## Options

**A. Flip the default to `always` for every write tool.**
Safe against injection on paper. In practice every new write tool stalls in live channels, because there is no approver there. Builders would learn to switch it off at once, so the default protects nobody. Rejected, unless option C's approver exists.

**B. Keep `never` (status quo).**
No stall. But an injection can drive any write the agent holds, unseen, and the builder is never told that this is the trade.

**C. Add an approval mode a live conversation can answer: the customer confirms.**
A new value, `approval: "confirm"`. Before the tool runs, the runtime, not the model, renders a fixed card: what will happen, the bound and filled fields, and two buttons (confirm and cancel). The customer's click is the decision (`agent.approval`). This works in the web chat (choices exist, ADR-123) and in channels with buttons (ADR-123 §1). Text-only channels fall back to "reply yes or no", matched by code.
It stops injections that act *against* the customer (a passage that books, cancels or sends on their behalf). It does not stop a customer who wants to abuse the tool; the bound fields and the tool's own limits cover that case.

**D. Risk tiers by what the tool can reach.**
- Writes that stay inside the customer's own record (CRM actions bound to their contact, a table row keyed to them) keep `never`. Their blast radius is one record of the person typing.
- Writes that leave Wakeelk or touch other people's data default to `confirm` once C exists, and to `always` until then: HTTP non-GET, MCP, connector writes, `code` with network.

**E. Make the trade visible.**
Publish lists every write tool set to `never` and asks the builder to tick "this tool may act without anyone confirming". The Architect never drafts an outbound write tool with `never`. The run log already records the setting (ADR-120 §2).

## Recommendation

**D + E now, C next.**

1. **Now (small, no live change):**
   - New HTTP non-GET, MCP and `code` tools default to `always` in the zod spec.
   - CRM and table writes keep `never`.
   - The Publish dialog shows the list from E and needs the tick.
   - The Architect follows the same rule.
   - Stored agents keep their explicit values, so production behaviour is unchanged.
2. **Next (its own PR):**
   - The `confirm` mode from C, with its card in the web chat and on Chatwoot buttons.
   - Outbound write tools then default to `confirm` instead of `always`.
3. **Fix ADR-120's stall at the same time:**
   - A connector write set to `always` in a live channel with no approver should not be left waiting.
   - Until `confirm` exists, the runtime should decline the call with a clear message to the customer ("this needs a person; I've passed it on") and hand off, rather than leave the turn waiting.

## Consequences

- New agents are safer by default without stalling live conversations. Existing agents are unchanged until their builder edits the tool.
- One more spec value (`confirm`) and one runtime-rendered card. The card is drawn by code from the tool's declared fields, never written by the model, so an injection cannot change what the customer is asked.
- Contract change in `packages/contracts/src/agent-spec.ts` (`ToolApproval` gains `confirm`; per-kind defaults). The Studio tool inspector and the Publish dialog change, so they need the screenshot review.
- Tests: a prompt-injection fixture (a knowledge passage that asks for a write) must end in `approval_required` or `confirm` and never in a tool call. Plus a live-channel test showing that `always` without an approver hands off instead of stalling. Plus the Arabic fixtures for the card.

## Questions for Eyad (answered 2026-12-20: yes to all three)

1. Is the customer an acceptable approver (`confirm`) for writes that act on their own behalf? **Yes.** A store worker cannot sit behind every chat.
2. Should CRM writes bound to the customer's own contact stay `never` (ADR-115)? **Yes.**
3. Until `confirm` ships, should an `always` tool in a live channel hand off instead of waiting? **Yes.** A turn waiting on a decision nobody can give is the worse failure.

## Delivery

Step 1 is split in two PRs: (a) the per-kind defaults and the Architect rule, and (b) the Publish acknowledgement, a Studio change with its own screenshot review. Steps 2 and 3 follow, one PR each.

## Step 3, as built (2026-12-20)

- **The open question is settled with a test.** A new message on a conversation that is waiting for an approval starts an ordinary turn. The paused tool call stays in the thread with no result, and every provider refuses that history, so the conversation failed on every later message. `closeUnansweredCalls` (`packages/agents/src/middleware.ts`) now gives each such call a "Not run" result, for the model call only. Conversations already stuck this way recover on their next message.
- **Who can approve.** `runTurn` takes an `approver`. The worker passes `none` for `live` conversations: the web chat, the Inbox channels and the Bridge. No live integrator sends `agent.approval` today. It passes `person` for the Studio test chat and evals.
- **With no approver**, a tool that needs approval keeps its name, description and schema, but never runs. It hands the conversation to a person once per turn, with a summary of what was asked, and returns `approval_unavailable` to the model. The model then tells the customer in one sentence. The turn ends as `handed_off`, never `waiting`.

## Step 2, as built (2026-12-20)

- **Contract:** `ToolApproval` is `never | confirm | always`. A tool can carry `confirmText`, the builder's question to the customer (3–300 characters).
- **Defaults:** HTTP non-GET, MCP and `code` with `fetch` default to `confirm`, and so does the connector schema. `defaultApproval` and the Studio's new connector cards follow the same rule. CRM, table, image and stored tools are unchanged.
- **Runtime (`packages/agents/src/confirm.ts`):** a `confirm` tool pauses in every channel, live included, because the customer is there to answer. On a pause the worker stores a `choice` message drawn by code:
  - the builder's question, or a plain one
  - the call's simple input fields as `name: value` lines, each cut to 80 characters
  - "Confirm" and "Cancel" in the card's language

  WhatsApp shows the choices as buttons; the web chat and the other channels show a numbered list.
- **Answer:** the customer's next message is read by code. It counts as an answer if it is the choice's label or value, its number (Arabic-Indic digits too), or a plain yes or no in Arabic or English. A yes runs the call once; a no tells the model the customer cancelled. Anything else, such as a question or a change with details, goes to the agent as a new message, and the call is closed as "Not run" (step 3).
- **Language:** the agent's own language if it is fixed. Otherwise the language of the customer's words, then of the builder's question, then Arabic.
- **Studio:** the tool inspector's switch is now "Before it runs", with three choices. Choosing "The customer confirms" shows "Question the customer sees". The Card editor keeps "Ask before every use" as a box and doesn't change who answers. The Studio test chat keeps its own approve and reject panel; the card goes to customers.

