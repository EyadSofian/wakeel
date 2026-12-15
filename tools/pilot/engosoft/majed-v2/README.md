# Majed v2 — Engosoft's website assistant as a Wakeelk agent

Majed (ماجد) answers visitors on engosoft.com as a course advisor and closer, and coaches enrolled
trainees. Until now its brain was a Botpress Cloud bot; its body is the «نور» widget and the Express
bridge in the public repo `EyadSofian/majed` (Chatwoot inbox 29, team 2). This folder rebuilds the
brain as a Studio v2 agent (ADR-079). The bridge keeps everything the user sees and switches brains
with one variable (`BRAIN=wakeelk`), so the move can be undone instantly.

Engosoft's content stays out of this public repository. The prompt, the knowledge files, the n8n
webhook addresses (they take no credential, so their addresses are secrets) and the page
corrections live in the git-ignored `docs/pilot/engosoft/private/`:

| Private file | What |
|---|---|
| `migration/sources/majed-bpz/` | The Botpress export: `bot.json`, `cloud_files.json`, the four KB files |
| `majed-v2/instructions.md` | The new prompt, with `{{CATALOGUE}}` where the catalogue index goes |
| `majed-v2/webhooks.json` | `{ saveNotes, calendar, quizEmail }`: the live bot's n8n webhooks |
| `majed-v2/overrides.json` | Page corrections a person approved (`{ "pages": { "<name>": url \| null } }`) |
| `majed-v2/webhooks.test.json` | Optional, same shape as `webhooks.json`: sinks for a test agent (`--webhooks`), so evals never e-mail anyone |

## Build

```bash
pnpm tsx tools/pilot/engosoft/majed-v2/build.ts --kb <kb id> [--reasoning low] [--check-links] [--webhooks <file>]
```

Writes `private/majed-v2/out/`: `majed.agent.json` (the agent document), `kb/*.md` (the files to
upload to the knowledge base) and, with `--check-links`, `links.md` (every engosoft.com link and its
HTTP status; behind a proxy run with `NODE_USE_ENV_PROXY=1`).

## What moved where

| Botpress | Wakeelk v2 |
|---|---|
| One Autonomous Node, 28,365-character prompt (9,087 tokens) | Instructions: rules 14,380 characters (5,255 tokens, −42%) + a catalogue index of 4,369 tokens. The whole system prompt is the same on every call, so it is served from the provider's prompt cache |
| KB search on every course question (and an open web search) | Course existence, page, attendance modes, instructor and package contents come from the index: no search hop. The KB (`search_engosoft`) is for descriptions, outlines, promo/review links, bios and company facts |
| KB file with an override section (`# تعديلات`) indexed as is: a search could return a stale link next to its correction | `catalogue.ts` applies every correction once; the KB gets a cleaned courses file. The index, the KB and the evals read the same parsed data |
| Sales playbook KB file | Not uploaded: its scripts contradict the live prompt (Gulf greetings, handoff on a bare buy intent). Its useful rules are in the instructions |
| "Digital Marketing" record with no page, while the prompt says marketing is not offered | Left out of the catalogue and the KB |
| Transitions → Execute Code → n8n (notes PDF, calendar, quiz e-mail) | HTTP tools `save_notes`, `create_calendar_event`, `email_quiz_result`, same webhooks, same body fields; the model calls them and keeps talking. The e-mail guard is in the instructions and the tools require the confirmed address |
| `{{system.dateTime}}` with a fixed +02:00 | `cairo_now` (sandbox code tool): Cairo date, weekday and time, with Egypt's summer time (UTC+3 from the last Friday of April to the last Thursday of October) |
| Complaint and sales transitions → Chatwoot API with a hard-coded admin token | One handoff tool, `handoff_to_staff`: reason `شكوى: …` or `مبيعات: …` (routing) and the model's `summary`. The bridge receives `handoff.requested` and does what it already does for its own handoffs: status open, team 2, the summary as a private note, the n8n staff alert, the 3-hour auto-return. No Chatwoot token in the agent |
| Timeout workflow (3 min) → follow-up message + `majed-timeout-handoff` | In the bridge (Wakeelk has no scheduler): the same three messages, picked from the last bot message, and the same n8n lead body |
| Choice component (buttons) | The agent ends a message with `[[buttons: a \| b]]`; the bridge turns it into the widget's quick-reply pills (v2 agents cannot send a `choice` message yet) |
| Policy agent for competitors (switched off on the node) | A hard rule in the instructions, checked on every eval reply |
| `preloadUserData` reading a payload the Chat API never carried | `user.attributes.isEnrolled` from the Odoo context (ADR-107, see below) |
| Gemini 3.5 Flash | `gpt-6.1-terra`, reasoning `low`, `gpt-6-luna` as fallback. Never Sol (the build refuses it) |
| Web search, unrestricted | None. Every link it could return was forbidden by the prompt's own link rule; the catalogue holds all 56 records and 15 extra pages, and anything else goes to https://engosoft.com/shop |

## Live defects fixed

1. **Mode never set (G1).** `isEnrolled` was not a declared variable and the preload read a payload the
   Chat API never sends, so the model guessed the mode from free text. The bridge now derives
   `isEnrolled` from the Odoo context (enrolled courses > 0) and sends it in `user.attributes`.
2. **Handoff summary never sent (G4).** The node named `sendPrivateNote` repeated the assign/open
   calls; agents never saw a summary, and the bridge's alert and auto-return never ran on that path.
   Now every handoff goes through the bridge's `performHandoff`.
3. **Complaint e-mails unreachable (G5).** The two e-mail nodes had no incoming transition. The
   bridge's `handoff` alert now carries `category: complaint` and the complaint mailboxes
   (`COMPLAINT_NOTIFY_EMAILS`), so the existing n8n alert workflow can e-mail them.
4. **Variable names (G3) and the quoted-reply format (G6).** No variables any more (the checkpointer
   keeps the conversation); the instructions read the quote prefix the bridge actually sends,
   «↩️ ردًّا على رسالة ماجد السابقة: «…»».
5. **Duplicate and catch-all quiz transitions (G8)** are gone with the transitions; the timeout
   message is chosen from the last bot message, so it is no longer always the generic one.
6. **Unauthenticated `/widget/*` endpoints.** Signed per-conversation tokens, with `warn` before
   `enforce` so open widgets keep working (in the majed repo).
7. **Broken links.** On 2026-12-15, 7 of the 66 engosoft.com links in the KB answered 403 or 500
   (PMP, both automotive courses, Revit family creation (structure), and the infrastructure,
   automotive and road tracks). The live bot sends them. `overrides.json` removes them (Majed sends
   the shop instead) or replaces same-course renames; the owner should choose the PMP page.

## End-user context (ADR-107)

The bridge sends the Odoo context as `user.attributes` (`isEnrolled`, name, e-mail, enrolled
courses, progress, top three courses with their next lesson) and, with every message, `metadata`
(`welcomeShown` when the widget's own welcome was shown, and `page`: path, title, course on the
page). The agent reads both as the `<user_context>` block, sent again only when it changes: never
in the system prompt, and nothing secret in either. Handoffs carry the model's `summary`, which the
bridge posts as the Chatwoot private note.

## Evals

```bash
PLATFORM_OPENAI_API_KEY=… pnpm tsx tools/pilot/engosoft/majed-v2/evals/run.ts --target local
MAJED_BRIDGE_URL=…/v1/bridge MAJED_BRIDGE_KEY=wk_bridge_… pnpm tsx tools/pilot/engosoft/majed-v2/evals/run.ts --target bridge
BOTPRESS_CHAT_WEBHOOK_ID=… pnpm tsx tools/pilot/engosoft/majed-v2/evals/run.ts --target botpress
```

`evals/cases.ts` holds the cases (questions only; expected pages are looked up in the catalogue by
record name). Every reply is checked against the data by `checks.ts`: links only from the catalogue,
the KB files or the instructions, written exactly; no price or percentage in any currency; no
competitor; Modern Standard Arabic (whole-word dialect markers); no lifetime access, retired offers,
certificate-issuer claims, leaked context or stray tags; the buttons line well formed. Then each
case's own expectations: pages, handoff kind, tools called and their arguments (e-mail, score,
Cairo date and time). The report gives p50/p95 for the whole turn and the first text, tokens and
cost per turn and per conversation (in process; over the Bridge API tokens are read from the Runs
screen). The real-model run is meant for `--target bridge` against a test agent in the production
workspace built with `--webhooks` sinks: no model key is copied to a laptop. Without a Botpress
webhook id the report adds the Botpress baseline as a labelled ESTIMATE (prompt tokens per call and
hops per course question), never as a measurement. `pnpm check` runs only the fake-model tests.

## Gaps on the platform

| Gap | Effect on Majed | Where it is handled |
|---|---|---|
| Agents cannot send `choice` messages | Buttons travel as a `[[buttons: …]]` last line the bridge renders | ADR-108 |
| Images reach the agent as «[The user sent an image]» | Majed no longer sees screenshots (Botpress had vision) | Queued as platform work; not worked around in the prompt |
| One model per agent | No luna for greetings: the bridge's own welcome answers the first open with no model at all; small talk is short on terra | Queued as platform work (small-talk fast model) |
| No scheduler | The idle follow-up runs in the bridge | — |
