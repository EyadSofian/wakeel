# Pilot: Engosoft's survey agent (v2 agent)

Engosoft's Customer Success hub (`engosoft-cs-hub`, private repo, on Railway) sends a trainee an
approved WhatsApp template from Chatwoot inbox 25 and labels the conversation `survey-bot`.
Chatwoot-Actions sends that conversation's messages to this agent through the Bridge API in wait
mode and posts its reply back (Chatwoot-Actions PR #29). It runs on the deployed platform as it is:
no router pair or bound fields needed. The agent asks the satisfaction survey, or the certification readiness
form, one question at a time and saves every answer through the hub, which saves it in Odoo through
the survey module's own validation.

- `tools/pilot/engosoft/survey/spec.ts`: the agent (instructions, five HTTP tools, terra at `low`).
- `tools/pilot/engosoft/survey/build.ts`: the `wakeel.agent` export.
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

## Which survey: a signed session token

The deployed Bridge shows a v2 agent only the message text, so Chatwoot-Actions starts every message
with `<survey_session>s1.<conversation id>.<signature></survey_session>`, signed with a secret it
shares with the hub. Every tool sends it back as `session`, and the hub opens only the survey of that
conversation. The model copies the token, but it only ever sees its own conversation's token, and a
wrong character fails the signature instead of reaching another trainee's survey. The eval fails any
turn that sends a wrong token or shows the tag to the trainee. When ADR-110 §3 is deployed the token
can move to a bound field without changing the hub.

## Going live

1. Import `survey.agent.json` (from `build.ts`) in the Engosoft workspace, set the agent secret
   `CS_HUB_AUTHORIZATION` = `Bearer ` + the hub's `survey-agent` token, and publish.
2. Add a Bridge connection to it; its key is Chatwoot-Actions' `SURVEY_BRIDGE_KEY`.
3. Chatwoot-Actions and the hub share `SURVEY_SESSION_SECRET`.
4. If the agent does not answer, Chatwoot-Actions hands the conversation to Amr Tamer (agent 114).
5. Until the survey templates are approved, the hub uses the approved `customer_request_support`
   (invite) and `follow_up` (reminder) on inbox 25.

## Eval

26 cases: Egyptian, Gulf, English, Arabizi and mixes; every question type (rating, NPS with 0,
choice by number and by words, several choices, course search with an ambiguous and a single match,
optional skip, free text); later versus stop; an off-topic question; a prompt injection asking to
score everything 10; the last question completing the survey. Every check is deterministic: saved
values are compared exactly, and every reply is checked for ids, links, prices and requests for the
trainee's name, phone or email.

**Results: not run with the real model yet** (no model key on this machine). Unit tests run the
harness through the real runtime on a fake model.
