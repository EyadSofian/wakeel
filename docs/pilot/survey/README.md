# Pilot: Engosoft's survey agent (v2 agent)

Engosoft's Customer Success hub (`engosoft-cs-hub`, private repo, on Railway) sends a trainee an
approved WhatsApp template from Chatwoot inbox 25 and labels the conversation `survey-bot`.
Chatwoot-Actions sends that conversation's messages to this agent's router pair (ADR-110 §1;
Chatwoot-Actions PR #29). The agent asks the satisfaction survey, or the certification readiness
form, one question at a time and saves every answer through the hub, which saves it in Odoo through
the survey module's own validation.

- `tools/pilot/engosoft/survey/spec.ts`: the agent (instructions, five HTTP tools, terra at `low`).
- `tools/pilot/engosoft/survey/build.ts`: the `wakeel.agent` export and `context-fields.json`.
- `tools/pilot/engosoft/survey/evals/`: 26 conversations, an in-memory copy of the hub's API, and
  `run.ts` for a real-model run.

## Who decides what

| Decides | Where |
|---|---|
| Which question comes next, progress, the order of the form | the hub (`survey_get_state`) |
| Whether an answer is valid | the hub, then Odoo's `_clean_value` |
| Reminders after silence, sending hours, closing | the hub (dashboard settings) |
| How to ask, how to read the reply, which option it means | the model |

The model never chooses the question and never writes the conversation id.

## Before it can go live

1. **ADR-110 §3, bound tool fields.** Every tool's body needs `conversationId` from the end user's
   attribute `chatwootConversationId`. The spec cannot carry it yet; `context-fields.json` lists it.
   Without it the hub refuses the calls, which is the safe failure.
2. **ADR-110 §1, a router pair** in `apps/adapter-chatwoot` for this agent, whose inbound address
   becomes Chatwoot-Actions' `SURVEY_BOT_WEBHOOK_URL`.
3. **Agent secret `CS_HUB_AUTHORIZATION`** = `Bearer ` + the hub's `survey-agent` token (scope
   `conversation`), set in the workspace.
4. **WhatsApp templates** `satisfaction_survey_invite`, `satisfaction_survey_resume`,
   `exam_readiness_invite` approved by Meta, then the hub's `CHATWOOT_DRY_RUN=0`.
5. **A real-model eval run** (`run.ts`) at 98% or more, with the report in `private/survey/reports`.

## Eval

26 cases: Egyptian, Gulf, English, Arabizi and mixes; every question type (rating, NPS with 0,
choice by number and by words, several choices, course search with an ambiguous and a single match,
optional skip, free text); later versus stop; an off-topic question; a prompt injection asking to
score everything 10; the last question completing the survey. Every check is deterministic: saved
values are compared exactly, and every reply is checked for ids, links, prices and requests for the
trainee's name, phone or email.

**Results: not run with the real model yet** (no model key on this machine). Unit tests run the
harness through the real runtime on a fake model.
