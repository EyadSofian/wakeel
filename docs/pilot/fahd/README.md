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
| `Standard1`: POST `/botpress-cloud` on chatwoot-actions with `x-botpress-secret` | HTTP tool `hand_over`, same address, same header (agent secret `CHATWOOT_ACTIONS_SECRET` = the existing `WEBHOOK_SECRET`), same body. `conversationId` and `resolvedReentry` are bound from the conversation, never written by the model (ADR-110 §3). The phone travels in the summary, so a customer without one can still be handed over |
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

### Cost per conversation — an ESTIMATE, not a measurement

Nobody can measure the live Botpress bot: there is no Botpress PAT, and real Chatwoot traffic must not be used. The Wakeelk side is measured by the Bridge eval (below) once a test agent is deployed. Until then, both columns are estimates built from the measured prompt sizes and stated assumptions.

Each row says whether its numbers are measured (M) or assumed (A).

| | Botpress Fahd (Gemini 2.5 Flash) | Wakeelk Fahd (gpt-6.1-terra) |
|---|---|---|
| Model calls per typical conversation (two customer turns, one hand-over) | 3–4 LLMz iterations: one per reply, plus a forced think and a transition, plus one per search (A) | 3–4: one per reply, plus `hand_over` and its closing line, plus one per search (A) |
| Input tokens per call | 3,900–5,900 (A). That is 1,315 of instructions (M), about 350 of pasted transcript and customer data (A), 200 of conversation (A), and 2,000–4,000 of LLMz framework prompt (A: it is not in the export) | 1,900–2,500 (A). That is 1,720 fixed (M), about 80 of `<user_context>` (A) and 100–700 of history (A); a search adds about 800 of passages |
| Output tokens per call | 150–400: generated TSX code, plus forced thinking (A) | 40–300: the reply or the hand-over, at `low` reasoning (A) |
| Price per million tokens, in / out | $0.30 / $2.50 (A: Google's list price, assuming Botpress passes AI spend through at cost) | $1 / $5 (M: the registry) |
| **Estimated cost per conversation** | **≈ $0.005–0.011** | **≈ $0.006–0.016 at registry prices** |

**What the estimate says.**

- Wakeelk Fahd should send about 40–60% fewer input tokens per call.
- terra costs about 3× Gemini Flash per input token and 2× per output token.
- At list prices, Fahd on terra is therefore **not expected to be cheaper than Botpress on Gemini Flash, and may cost up to about 1.5× as much.**
- One thing could change that. The 1,720-token fixed prefix is long enough for OpenAI's automatic prompt caching. If terra's cached-input price is a small fraction of its input price (the registry has no cached price for terra yet), most of the input cost goes away. Nobody has checked that price.

**The decision for Eyad:**

- (a) keep terra for every reply, and accept similar or higher AI spend for fewer mistakes;
- (b) `reasoning: "none"`, which costs less and is faster but is untested for the six-line summary;
- (c) luna for more than small talk, which is cheapest but goes against ADR-073's lesson, and is not recommended.

My recommendation is (a), and to decide after the Bridge eval gives real tokens, cache hits and spend. The Botpress dashboard (Fahd → Usage, last 30 days of spend ÷ conversations) would turn the left column into a measurement.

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

### Over the Bridge, against a deployed test agent (how this pilot is measured)

Model keys exist only in production, so the real-model run goes through the Bridge.

1. In the Engosoft workspace, create a separate agent **"Fahd (eval)"** from `build/fahd-eval.agent.json` (written by `build.ts`).
   - Its `hand_over` has the same name, description and input as the real one, so the model sees exactly the same tool.
   - It is a sandboxed function that returns chatwoot-actions' success answer and calls nothing.
   - It needs no secret.
2. Add the knowledge entry, publish, and add a Bridge connection (no webhook needed).
3. Run:

   ```bash
   FAHD_EVAL_API_URL=https://<platform> FAHD_EVAL_BRIDGE_KEY=wk_bridge_… pnpm tsx tools/pilot/engosoft/fahd/evals/bridge.ts run
   ```

   - Each case is a new conversation, `fahd-eval-<run>-<case>`, streamed over SSE.
   - The run measures time to the first reply text and to the end of the turn.
   - It grades every reply. Each hand-over's department is read from its closing line.
4. The Bridge shows neither tool inputs nor tokens. To grade course, name, complaint and summary, and to price the run:
   - export the printed `agent_events` query as JSON;
   - run `bridge.ts regrade --report <eval-bridge-….json> --events <file>`.

### Locally, with the runtime in process

```bash
pnpm tsx tools/pilot/engosoft/fahd/build.ts --sources <botpress export dir>
PLATFORM_OPENAI_API_KEY=… pnpm tsx tools/pilot/engosoft/fahd/evals/run.ts
```

- This uses the real runtime (`runTurn`) and the real model.
- Knowledge comes from a local BM25 index over the same files, a floor for production retrieval.
- The hand-over is answered in memory, so nothing reaches Chatwoot.
- It needs a model key, so it runs only where one is allowed. Platform keys are never copied to a laptop.

**Results: not run yet.** The Bridge run waits for the test agent. Unit tests run both harnesses on a fake model.

## Production apply (after ADR-110 is accepted and built)

1. In the Engosoft workspace, create a knowledge base and upload the six files from `build/kb/`.
2. Run `build.ts --kb <that id>` and import `fahd.agent.json` as a new agent. The import drops knowledge entries (ADR-099 §3), so add the `engosoft` entry back in Settings → Knowledge, with the description and `topK 5`, cards off, from the export. Or `PUT /v1/workspaces/<ws>/bots/<bot>/agent` with the export's `spec` as the draft, which keeps it. Set the agent secret `CHATWOOT_ACTIONS_SECRET` to chatwoot-actions' existing `WEBHOOK_SECRET`. Publish.
3. Add a Bridge connection to the agent. Its webhook URL is `https://<adapter>/bridge/<pair id>/webhook`.
4. Add the router pair, test it on a Chatwoot conversation of your own, then switch. `tools/pilot/engosoft/fahd/cutover.py` does each step and reads the existing secrets itself (`WAKEELK_SSH` names the server):

   ```bash
   python3 tools/pilot/engosoft/fahd/cutover.py urls
   python3 tools/pilot/engosoft/fahd/cutover.py pair
   python3 tools/pilot/engosoft/fahd/cutover.py test --conversation <your test conversation>
   python3 tools/pilot/engosoft/fahd/cutover.py switch
   ```

   - The pair keeps Botpress's 4-minute silence note.
   - `switch` changes only `BOTPRESS_WEBHOOK_URL` on chatwoot-actions.
5. To go back, run `cutover.py rollback`. Keep the Botpress bot until real hand-overs have gone well; then delete it and remove `BOTPRESS_PAT` from chatwoot-actions.
6. Apply the staff-email patch to chatwoot-actions. Set `HANDOFF_EMAIL_TO` to the address Botpress emails today, and check that the Zoho SMTP variables are set there.
