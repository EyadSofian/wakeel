# Pilot: Fahd (Engosoft) from Botpress to a v2 agent

Fahd is Engosoft's triage assistant on Chatwoot. It answers customers who write again after their conversation was resolved. It works out whether they need sales, operations (trainee support) or a formal complaint, asks only for what is missing and hands the conversation to people.

The prompt and the knowledge files are Engosoft's content, so they stay out of this public repository, in `docs/pilot/engosoft/private/fahd/` (git-ignored).

- `tools/pilot/engosoft/fahd/build.ts` builds the agent export (`wakeel.agent`) and stages the knowledge files from them.
- `tools/pilot/engosoft/fahd/evals/` holds the eval set and the timing run.

## What is live in Botpress, and what moves

Only 8 of the 27 nodes in the Botpress export can be reached from the start node. The rest is old canvas.

| Botpress (live) | Wakeelk |
|---|---|
| `chatwoot-actions` gates the bot. It forwards only `needs-bot` conversations with no active human, or fresh re-entries after a resolve, and skips broadcasts. It transcribes voice notes and sends a "resolved re-entry" flag | Unchanged. chatwoot-actions keeps every gate. Its `BOTPRESS_WEBHOOK_URL` points at the adapter's router pair (ADR-110 §1) |
| `Save_Chatwoot_IDs`: name, phone and conversation id from the forwarded payload; a 10-message transcript pasted into the prompt | The adapter maps them to the Bridge user (name, phone, `chatwootConversationId`). The agent reads them as `<user_context>` data (ADR-107), never in the system prompt. The conversation history is the agent's thread |
| `Standard4`: end silently without the flag | Not needed: chatwoot-actions sets the flag on every message it forwards, and forwards nothing else |
| Autonomous node "Fahad", Gemini 2.5 Flash, 5,759-character instructions, KB search, transition with forced thinking | Agent `Fahd` on `gpt-6.1-terra`, reasoning `low`, 4,523-character instructions (same rules and the same four closing lines, word for word), `search_engosoft` |
| `Standard1`: POST `/botpress-cloud` on chatwoot-actions with `x-botpress-secret` | HTTP tool `hand_over`, same address, same header (agent secret `CHATWOOT_ACTIONS_SECRET` = the existing `WEBHOOK_SECRET`), same body. `conversationId`, `phone` and `resolvedReentry` are bound from the conversation, never written by the model (ADR-110 §3) |
| `send_email`: every hand-over, titled "New complaint for " with an empty name | Moved to chatwoot-actions next to the routing (a separate patch): the subject names the request and the customer, and the body links the conversation |
| Timeout flow (4 min): private note and open, with a Chatwoot token hard-coded in the flow, also after a hand-over | The adapter's inactivity note (ADR-110 §2), with the existing `CHATWOOT_API_TOKEN`. It is skipped once `needs-bot` is gone (handed over or taken by a person) |
| Error flow: "Sorry, an error occurred" in English | The adapter hands the conversation to operations with an Arabic note (ADR-110 §1) |
| KB `kb_01KGCMXT0N0BDY5E4DXDT0DBZK`, 6 files | The same 6 files in one workspace knowledge base. Page cards are off, because Fahd sends no links |

### Dropped on purpose

- **Orphaned designs:**
  - the sales consultant node (`Sales_bot`) and the student-status node (`opration_ai`, n8n/Odoo lookups);
  - lead capture (`Date_client`, phone/name/email capture);
  - the Botpress HITL plugin flow.
  - None of them is reachable today. Rebuilding them would be new scope.
- **The operations playbook (`Document 23 (2).docx`):** it holds internal procedures and a reset password, and must never be served to customers.
- **The duplicate and "Test" knowledge bases.**
- **The Botpress Improvement integration (`inject_learnings`):** it appended learnings to the system prompt. If its Feedback table has rows worth keeping, export them, and they become eval cases rather than prompt text.
- **`TranslatorAgent` and `VisionAgent`:** Fahd follows the customer's language in its instructions. chatwoot-actions forwards only text (and transcribed voice), so no image ever reached Botpress either.

## Efficiency

| Per model call | Botpress Fahd | Wakeelk Fahd |
|---|---|---|
| Instructions | 1,315 tokens, plus the pasted transcript and the LLMz framework prompt | 1,060 tokens |
| Whole fixed prompt (rules, instructions, tool definitions) | not in the export | about 1,720 tokens, the same on every call, so the provider caches it |
| Thinking before the hand-over | forced (`forceThink: true`) | `low` reasoning effort |
| Knowledge search | always available, one LLMz iteration per search | only when the customer asks a course question (`autoRetrieve: false`) |

Token counts use the `o200k_base` tokenizer as a proxy for both models.

We have not measured the Botpress side. Its AI spend per conversation is in the Botpress dashboard (Fahd → Usage). Open item: read the last 30 days of spend and conversation count there and put them next to the eval numbers below.

## Eval

There are 29 conversations in `evals/cases.ts`:

- sales ×12, operations ×8, complaints ×4 (one of them turns into a support request);
- out of scope, a bare greeting and prompt-injection/safety ×5;
- knowledge facts ×6;
- Egyptian ×16, Gulf ×6, formal Arabic ×2, English ×3, Arabizi ×1, and Arabic–English mixes ×2. A case can have several tags.

Every check is deterministic. These rules apply to every reply:

- no price;
- no link;
- never asks for a phone number or email;
- no internal words.

Per case it checks:

- the department and course in the hand-over;
- the six-line summary with the customer's own phone;
- the fixed closing line, word for word;
- exactly one hand-over, and no unneeded questions;
- knowledge facts: 27 hours, Tabby/Tamara, the instructor, recorded or online, working hours.

```bash
pnpm tsx tools/pilot/engosoft/fahd/build.ts --sources <botpress export dir>
PLATFORM_OPENAI_API_KEY=… pnpm tsx tools/pilot/engosoft/fahd/evals/run.ts
```

The run uses the real runtime (`runTurn`) and the real model. Knowledge comes from a local BM25 index over the same files, which is a floor for production retrieval. The hand-over is answered in memory, so nothing reaches Chatwoot.

**Results: not run yet.** No model key is available on the build machine (see the PR).

## Production apply (after ADR-110 is accepted and built)

1. In the Engosoft workspace, create a knowledge base and upload the six files from `build/kb/`.
2. Run `build.ts --kb <that id>` and import `fahd.agent.json` as a new agent. The import drops knowledge entries (ADR-099 §3), so add the `engosoft` entry back in Settings → Knowledge, with the description and `topK 5`, cards off, from the export. Or `PUT /v1/workspaces/<ws>/bots/<bot>/agent` with the export's `spec` as the draft, which keeps it. Set the agent secret `CHATWOOT_ACTIONS_SECRET` to chatwoot-actions' existing `WEBHOOK_SECRET`. Publish.
3. Add a Bridge connection to the agent. Its webhook URL is `https://<adapter>/bridge/<pair id>/webhook`.
4. Add a router pair to the adapter's `ADAPTER_PAIRS`:
   - `routerBaseUrl` is chatwoot-actions;
   - `routerSecret` is the existing `WEBHOOK_SECRET`;
   - `chatwootToken` is the existing `CHATWOOT_API_TOKEN`;
   - `inactivity` is 4 minutes, with the Botpress note text.
5. On chatwoot-actions, set `BOTPRESS_WEBHOOK_URL` to `https://<adapter>/router/<pair id>/messages`. To roll back, set it back.
6. Apply the staff-email patch to chatwoot-actions. Set `HANDOFF_EMAIL_TO` to the address Botpress emails today, and check that the Zoho SMTP variables are set there.
