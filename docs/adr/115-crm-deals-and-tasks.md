# ADR-115: CRM (companies, pipelines, deals) and tasks

**Status:** proposed (2026-12-17). Built in Phase 39, after the inbox core.
**Depends on:** ADR-112, ADR-113 (contacts), ADR-107 and ADR-110 (end-user context and bound tool fields), ADR-109 (tools), ADR-085 (plans).
**Rules ported from:** Avenor CRM `Crm` module (`Pipeline`, `Opportunity`, `TaskItem`, `Contact`). Concepts only, no code copied.

## Context

A conversation ends in a sale, a booking or a follow-up. Without deals and tasks next to the inbox, staff keep that in a spreadsheet, and agents cannot create it. Avenor's rules for pipelines, stage requirements, next steps and reminders are stricter than most CRMs and worth keeping exactly.

## Decision

### 1. Records

| Table | Prefix | Notes |
|---|---|---|
| `companies` | `co` | name, domain, industry, city, country. |
| `labels`, `record_labels` | `lbl`, `rlb` | Colour label applied to contacts and/or deals (`applies_to`: `contact`, `deal`, `both`). |
| `custom_field_defs` | `cfd` | Per entity (`contact`, `deal`, `company`), key, bilingual label, type `text`, `number`, `date`, `select`, `boolean`. Values stay in a JSON column validated against the definitions on write. Archive, never delete. |
| `pipelines`, `pipeline_stages` | `pip`, `stg` | Several pipelines per workspace, one default. ≤ 20 open stages; every pipeline has exactly one Won and one Lost terminal stage. Stages are archived, never deleted. |
| `lost_reasons` | `lrs` | Per workspace, stable `code`, bilingual label, active flag. |
| `deals` | `deal` | contact, optional company, pipeline, stage, status (`open`, `won`, `lost`), title, value (minor units) and currency, expected close, owner, next step and due, `no_next_step_reason`, lost reason and note, source thread (nullable), first touch, custom fields. |
| `deal_line_items` | `dli` | ≤ 50; when lines exist the value is computed from them, never typed. |
| `deal_stage_changes` | `dsc` | Append-only history that stores the stage **names** at the time (renames and reorders never rewrite history), the actor, the source (`user`, `manager_override`, `reopen`, `pipeline_edit`, `agent`, `import`) and a reason. |
| `deal_notes` | `dnt` | Append-only notes on a deal. |
| `tasks` | `task` | See §3. |

Contacts come from ADR-113 and gain `company_id`, labels and custom fields here.

### 2. Deal rules

- **Currencies:** AED, SAR, QAR, KWD, BHD, OMR, EGP, USD, EUR, GBP. Amounts are integer minor units, capped at 10¹² minor units (a database check mirrors the domain check). Currency minor-unit digits come from a table (KWD, BHD, OMR have three).
- **Next step:** an open deal must have a next step, or an explicit reason why there is none. The API refuses to leave a deal with neither.
- **Stage requirements:** each open stage may require `value`, `expected_close`, `next_step`, or `field:<custom key>`. Moving into a stage with missing requirements is refused with the list of what is missing. A user with `crm.override` may override with a reason; the history records `manager_override`.
- **Won** requires `value`; same override rule. **Lost** requires an active lost reason; note ≤ 1,000 characters. **Reopen** requires a reason and returns the deal to the first active open stage.
- **Moves** only between open, active stages of the deal's own pipeline. Closing uses Win or Lose, never a plain move.
- **Pipeline edit:** a removed stage is archived; its open deals move to a stage the admin names in the same request, each move written to history as `pipeline_edit`. A pipeline with open deals cannot be archived.
- **Concurrency:** deals are mutable documents: `ETag` / `If-Match` (CLAUDE.md §6). Stage moves and closes run in one transaction with the history row.
- **Pipelines are sold, not hard-coded:** plans (ADR-085) set `pipelines`, `deals` and `contacts` limits; numbers are agreed in Phase 39.

### 3. Tasks

- Fields: title (≤ 200), description (≤ 2,000), type (`follow_up`, `call`, `whatsapp`, `email`, `meeting`, `proposal`, `other`), priority (`low`, `normal`, `high`, `urgent`), `due_at`, `remind_at`, assignee member, optional links to a deal, a contact and an inbox thread (with the message id when created from a message), status (`open`, `done`, `cancelled`), outcome (≤ 1,000), created and completed by.
- **Complete** takes an optional outcome; **Cancel** takes a reason; **Reopen** is allowed from `done` or `cancelled`. Reassign checks the assignee is a member who can see the linked records.
- **Reminders fire once.** A job `task-reminders` (BullMQ repeatable, every minute) claims due tasks with `for update skip locked`, sets `reminder_fired_at`, and creates an in-app notification and (later) an email. Changing `remind_at` re-arms it. An overdue open task is flagged, and reminds again once at the due time if no reminder was set.
- Views: My tasks, Today, Overdue, By deal, By contact, Team (permission). Bulk complete and reassign preview the count before applying.
- Times are stored UTC and shown in the workspace's time zone (a new workspace setting, default `Africa/Cairo`).

### 4. Inbox links

- From a thread: **Create deal** (title and value prefilled from the contact and the last messages, first touch from the channel), **Create task** (linked to the message), **Move stage**. They create records through the same API the Deals and Tasks screens use.
- A deal won or lost writes a system event to the thread; a resolved thread can prompt "no next step recorded" when its deal has none.

### 5. Agent tools (all declared on the AgentSpec, none implicit)

`crm_find_contact`, `crm_upsert_contact`, `crm_create_deal`, `crm_move_stage`, `task_create`, `task_complete`. They are HTTP-free tool kinds (new `crm` tool kind in `AgentSpec`, ADR-079 §2) that call the same services as the API under the agent's workspace, with:

- **Bound fields** (ADR-110 §O): `contact_id` and `thread_id` come from the conversation, never from the model. A model cannot touch another customer's record.
- Writes carry the idempotency key `<thread>:<toolCallId>`; write tools default to `approval: ask` until the builder opts out.
- Stage requirements apply to agents too; an agent cannot override. A refusal returns the missing list so the model can ask the customer.
- Every call is a trace span with the record ids, never full contact fields.

### 6. Permissions

| Permission | owner | admin | builder | agent | viewer |
|---|---|---|---|---|---|
| `crm.read` | ✔ | ✔ | ✔ | ✔ | ✔ |
| `crm.write` | ✔ | ✔ | ✔ | ✔ |  |
| `crm.override` | ✔ | ✔ |  |  |  |
| `crm.configure` (pipelines, fields, lost reasons) | ✔ | ✔ |  |  |  |
| `task.read` | ✔ | ✔ | ✔ | ✔ | ✔ |
| `task.write` (own and assigned) | ✔ | ✔ | ✔ | ✔ |  |
| `task.manage` (all tasks) | ✔ | ✔ |  |  |  |

An `agent` sees deals and tasks they own or are assigned, and all deals when `crm.read_all` is on in workspace settings (default on for small teams). Branch scoping from Avenor is not ported (deferred).

### 7. Screens (Studio, dashboard system ADR-092)

**Contacts** (list, detail with timeline of threads, deals and tasks), **Deals** (board by stage with per-currency totals, list, deal page with history, lines, notes, tasks), **Tasks** (my tasks, today, overdue), and a **CRM settings** group (pipelines and stages with requirements, lost reasons, labels, custom fields). Each has empty, loading, error and RTL states and goes through the screenshot loop.

## Deferred

Merge contacts (and its re-linking of threads, deals and tasks), imports with reversal, branches, forecast and weighted pipeline value, deal products catalogue, task recurrence, email reminders until ADR-116 settles outbound email.

## Options considered

- **Keep deals as an agent "table" (ADR-047).** Rejected: no stage rules, no history, no board.
- **One generic "records" model.** Rejected: the rules above are per entity; a generic model would push them into configuration nobody can test.
- **Float amounts.** Rejected: integer minor units, as in Avenor.

## Consequences

- Migrations `0044_crm.sql` and `0045_tasks.sql`; `ids.ts` prefixes `co`, `lbl`, `rlb`, `cfd`, `pip`, `stg`, `lrs`, `deal`, `dli`, `dsc`, `dnt`, `task`.
- `AgentSpec` gains the `crm` tool kind: a contract change with fixtures and an OpenAPI agreement test.
- Pure rule modules `packages/crm` (deal and pipeline rules) and the tasks rules are table-tested at ≥ 90% coverage; API routes get integration tests and two-tenant tests on every table.
- Reports (won value by source, conversion by stage, lost reasons) come in Phase 42 on the same tables; history rows already carry what they need.

## Amendment: the agent's CRM tool (built)

This replaces the tool list in §5 with what was built: six actions instead of `find_contact`, `upsert_contact`, `task_complete`, and `approval` defaulting to `never`, not `ask`. A `crm` tool kind in the agent spec expands to up to six tools (`<name>_find_deals`, `_create_deal`, `_move_stage`, `_set_next_step`, `_add_note`, `_create_task`), chosen per agent. What was decided while building it:

- **Bound to the conversation's contact.** The worker resolves the contact from the inbox thread the conversation answers; no tool takes a contact id, and a deal that is not that contact's is `not_found`. A conversation outside the inbox, or a customer not saved as a contact, gets a clear refusal and nothing is written.
- **No win, no lose, no override, no reassignment.** Those stay with people. A stage's requirements apply to the agent in full; the refusal tells the model what is missing.
- **Repeat-safe.** Creating a deal or task that already exists (same title, same contact, still open) returns the existing one.
- **Attributed.** Stage history records `agent`; audit entries use the `system` actor with `meta.source = "agent"`; a note by the agent has no author member (`deal_notes.author_member_id` is nullable in 0043, which is unreleased).
- **Approval** follows the tool's own `approval` setting, default `never` like every tool, because a pause for a person's approval inside a live customer conversation would stall it. A builder who wants a person to approve each change sets it to `always`.
