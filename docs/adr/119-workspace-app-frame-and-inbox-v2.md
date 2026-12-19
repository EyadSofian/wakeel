# ADR-119: A full-height app frame, Inbox v2, and the CRM items brought forward

**Status:** accepted (Eyad, 2026-12-17: "موافق على الاتنين"). The questions at the end were not answered separately, so the recommended defaults apply. The Inbox and CRM endpoints it adds are 🔒 where they touch channel dispatch.

**Owner input:** Eyad, 2026-12-17. Paraphrased from Arabic:
- The omnichannel inbox and the other new pages are "very weak". Study the respond.io inbox, CRM pipelines and how a database screen is built. Use the whole page.
- Make the core features work as a real business.

He then chose:
- "Layout + Inbox" first;
- bring forward import and merge for contacts, lifecycle stages, reports and a notifications center.

**Changes:**
- ADR-112 point 5 and its order table: import, merge and reports move earlier.
- ADR-092: a second frame type is added.
- ADR-113 and ADR-115 gain the records below.

**Builds on:** ADR-118 (colour jobs), ADR-113 (inbox data model), ADR-115 (CRM and tasks).

**Evidence:** `docs/plans/2026-12-17-business-ui-audit.md`, which quotes the 1440 px baselines and the respond.io help pages.

## Context

1. **The page layout.** Inbox, Deals, Contacts and Tasks are built inside `DashboardFrame`: a page header, then cards, then content at a max width.
   - At 1440 px the inbox is a 300 px list beside an empty pane.
   - The board ends halfway down the screen.
   - These are workspace apps that a person keeps open all day. They need full height, full width, resizable panes and dense rows.
2. **The Inbox.** The respond.io Inbox has four areas:
   - **Views:** All, Mine, Unassigned and Collaborations; team inboxes; custom (saved-filter) inboxes with counts.
   - **List:** a status filter (Open, Snoozed, Closed), an Unreplied toggle, and a sort (newest, oldest, longest or shortest in the current state).
   - **Conversation:** with internal comments, @mentions, AI tone, translate and fix, and an AI summary.
   - **Contact sidebar:** fields, tags, channels, activity and attachments.

   Closing asks for a category and a summary, optionally required and optionally AI-written. The category is fixed once closed. These closing notes are what reports are built on. We have the data model for all but views, close categories, snippets, mentions and attachments-by-contact.
3. **The CRM.** Boards in mature sales CRMs move deals by drag and drop, offer a table view of the same records, weigh value by stage probability, and show how long a deal has sat in its stage. We have stage history (ADR-115), so ageing and probability are cheap. Drag and drop must still enforce stage requirements.
4. **Contacts as a database.** A record screen in the Attio or Airtable style is a table with saved views, typed columns (our custom fields), filters, sort, bulk actions, import and merge.

## Decision

### 1. `AppFrame` in `packages/ui`

- **A second frame next to `DashboardFrame`.** It keeps the same rail, workspace switcher and top bar (ADR-086 and ADR-092). The content becomes N panes:
  - full height (the page itself does not scroll; each pane scrolls on its own);
  - widths stored per user per screen, and resizable with the existing `Resizer` and `resize-model`;
  - collapsible to a 48 px strip;
  - logical sides for RTL.
- **Breakpoints:**
  - at 1280 px or more, all panes show;
  - below 1280 px, the sidebar pane becomes a `Sheet`;
  - below 960 px, one pane at a time with a back button.
- **It has no data fetching** (CLAUDE.md §4).

### 2. Inbox v2 (four panes)

1. **Views pane, 220 px.**
   - Mine, Unassigned, Mentions, All, then Teams (once Phase 42 adds teams), then Saved views.
   - Each view has a count. Unreplied counts are orange (ADR-118).
2. **List pane, 340 px.**
   - A status segmented control (Open, Snoozed, Closed), an Unreplied toggle, a sort (newest, oldest, longest waiting), and search.
   - A dense row: the channel mark, the name (`dir="auto"`), the last message, the time, the handler badge (turquoise for AI, blue for a person), the lifecycle pill and an SLA hint.
   - Multi-select for bulk assign, close and snooze.
3. **Thread pane, flexible.**
   - The header holds the assignee, Collaborators, Snooze, Close and the AI handler toggle.
   - The composer has Reply and Comment tabs:
     - `/` opens snippets;
     - `@` mentions a member;
     - AI assist offers tone, translate (Arabic ⇄ English), fix and shorten, all on the draft only and never sent by itself;
     - Summarise writes a draft comment.
   - When nothing is selected, the pane shows the view's numbers (open, unreplied, oldest waiting) instead of a blank state.
4. **Contact pane, 320 px.**
   - The contact (blue tile), the lifecycle stage, the assignee, labels and custom fields.
   - Open deals, with a "New deal" action.
   - Tasks, with a "New task" action.
   - Past conversations, and attachments.

**Closing.**
- Close opens a dialog with a category from the workspace list and a summary, which may be AI-drafted from the last 100 messages.
- The workspace chooses whether each is required.
- The category cannot change after close.
- A contact message reopens the conversation as a new cycle (ADR-113 cycles).

### 3. New records (each tenant table with RLS, the standard policy and a two-tenant test)

| Record | Fields that matter |
|---|---|
| `inbox_views` | owner, scope (private or workspace), filter JSON (zod), sort, position |
| `close_categories` | name, archived; workspace setting `close_notes: off \| optional \| required`, `close_summary_ai: bool` |
| `thread_closings` | cycle, category, summary, summary source (`human \| ai`), closed by. Written once. |
| `snippets` | shortcut, body (`dir="auto"`), scope, usage count |
| `mentions` | note, member, read at |
| `lifecycle_stages` | name, ramp colour, position, kind (`lead \| customer \| other`); contact `lifecycle_stage_id`; changes go to contact history |
| `notifications` | member, kind (`mention \| assigned \| task_due \| task_reminder \| handoff`), target, read at; a realtime event over the existing inbox stream |
| `contact_imports` | file, column mapping, dedupe key (phone in E.164 or email), counts, a row-error report; runs as a worker job |
| `contact_merges` | survivor, merged, field choices, moved threads, deals and tasks; undo within 24 h |

**Agent tools** (ADR-115 §5 style, each declared on the AgentSpec, none implicit):
- `contact.set_lifecycle_stage`
- `inbox.close_with_summary`

The `contact_id` binding comes from the conversation, never from the model.

### 4. CRM v2

- **Board:**
  - full height;
  - stage colours (ADR-118);
  - drag and drop with keyboard moves (Space to pick up, the arrow keys to move);
  - if a move breaks a stage requirement, the drop opens the requirement dialog prefilled, and the deal stays put until it is satisfied.
- **Column header:** the count, the total, and the weighted total (stage probability, set per stage, defaulting to the position share).
- **Card:**
  - the age in stage, which turns amber past the stage's "rotting" days, if set;
  - the next step;
  - the owner avatar.
- **Table view** of the same deals: typed columns, sort, filters, saved views (the same `views` model with `kind = deals`) and bulk move, owner change or label.
- **Tasks:** list, board by due bucket, and calendar (week/month).

### 5. Reports (read-only, from the records above and stage history)

- Conversations: by close category, by channel and by handler (AI or person).
- First response time and resolution time: median and p90.
- Pipeline: conversion per stage, won value, and average days per stage.
- Each is a dashboard page on `DashboardFrame` with the existing chart cards. Emulator and simulator traffic is excluded (CLAUDE.md §9).

### 6. Order (one PR each, stacked)

| # | PR | Notes |
|---|---|---|
| 44.2 | Tokens per ADR-118, contrast pairs, design-system text | Re-shoot all baselines |
| 44.3 | `AppFrame` with the gallery entry and shots | No screen moved yet |
| 44.4 | Inbox views, list filters and sort, saved views | API and screen |
| 44.5 | Contact pane, lifecycle stages and the agent tool | |
| 44.6 | Close categories, closing dialog and AI summary | |
| 44.7 | Snippets, mentions and the AI assist on drafts | AI assist uses the platform model keys (ADR-088), metered as utility calls |
| 44.8 | Notifications center | |
| 45.1 | Deals board v2 (drag, weights, ageing) and table view | |
| 45.2 | Contacts table, import and merge | Import runs in a worker job |
| 45.3 | Tasks views | |
| 45.4 | Reports | |
| 46.x | Knowledge Lake | Own ADR after 45 |

## Consequences

- Inbox, Deals, Contacts and Tasks move off `DashboardFrame`. Their shots are new baselines, with every state (empty, loading, error, RTL) in light and dark at 1280 and 1440.
- More tables mean more two-tenant tests. Import and merge are the riskiest (wrong merges): merge is undoable for 24 h, and import has a dry run that shows its counts first.
- AI summary and assist cost model tokens on the platform keys. They are counted as utility usage, not as conversations.
- Plans (ADR-085) gain limits for saved views and imports per month. The numbers come later with Eyad, and nothing is enforced before that.

## Questions for Eyad

1. Accept the four-pane inbox and the `AppFrame` as written?
2. Should close notes be optional by default, so the workspace has to turn on "required"?
3. Default lifecycle stages: New lead, Qualified, Customer, Churned. OK?
4. AI assist and summary on platform keys, counted as utility usage. OK?
