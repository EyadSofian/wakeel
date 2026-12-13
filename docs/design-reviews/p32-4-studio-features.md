# p32-4: every working backend feature gets a Studio screen

**Request:** Eyad, 2026-12-13: the Studio shows too few of the product's features. Give every working backend feature a screen in the ADR-092 dashboard system.

**Method:** each API route group was read, and so was the code path that serves an agent (ADR-079) end to end: `apps/worker/src/turn/drain.ts`, `packages/db/src/repos/agents.ts` and `versions.ts`, `apps/worker/src/eval/run.ts`. Since ADR-079, every Studio bot is an agent, so a route counts as **working** only if it works for an agent. Several routes predate ADR-079: they read the workflow draft (`assembleDraft`) or parse a version as a `BotDefinition`, so for an agent they fail.

## Coverage

Status:
- **shown**: a screen exists today.
- **build**: works for agents and gets a screen in this task.
- **fix + build**: the API breaks for agents; a small backend fix (tests first), then a screen.
- **hidden**: workflow-runtime only. No screen until it is ported (ADR-099 §4), because a screen over a broken path would be a fake state.

| Feature | API | Works for agents? | Screen | Status | PR |
|---|---|---|---|---|---|
| Version history | `GET …/bots/:botId/versions`, `GET …/versions/:id` | List: yes. Read one: **no**, `getVersion` parses `BotDefinition` | Agent → Versions | fix + build | p32-4-2 |
| Roll back | `POST …/versions/:id/rollback` | **No**, it validates a workflow definition | Versions, confirm dialog | fix + build | p32-4-2 |
| Restore to draft | `POST …/versions/:id/restore` | **No**, it writes workflow draft docs | Versions, confirm dialog | fix + build | p32-4-2 |
| Publish | `POST …/agent/publish` | yes | Publish dialog (unchanged) + "View history" link | shown | p32-4-2 |
| Conversation history | `GET …/bots/:botId/conversations` (+ search, status, errors, handed off, date) | yes (live conversations) | Conversations → "Conversations" view | build | p32-4-3 |
| Transcript | `GET …/conversations/:id` | yes | Conversation detail, `dir="auto"` | build | p32-4-3 |
| Runs and timeline | `GET …/agent/runs`, `…/runs/:turnId` | yes | Conversations → "Runs" view | shown | p32-4-3 adds the waterfall |
| Span trace and payload | `GET /turns/:turnId/trace`, `…/payload/:field` | **No**: agent turns write `agent_events`, not `trace_spans` | none; the agent's trace is its run events | hidden | — |
| Config vars and secrets | `GET/PUT/DELETE …/bots/:botId/config/:env/:key` | Values are loaded for agents, but writes need a key **declared in the workflow manifest**, which agents never edit | Agent → Settings → Secrets | fix + build | p32-4-4 |
| Export / import | `GET …/bots/:botId/export`, `POST …/bots/import` | **No**: exports the workflow draft | Agent → Settings → Export, Agents → Import | fix + build | p32-4-4 |
| Evals | `…/bots/:botId/evals/*` (only when `options.evals`) | **No**: runs snapshot `assembleDraft` and the runner reads a `BotDefinition` | none | hidden (follow-up) | — |
| Emulator replay, run-from, state | `…/emulator/replay/:turnId`, `…/run-from`, `…/state` | **No**: run-from starts at a workflow node; replay results read spans | none; Test uses the agent test chat | hidden | — |
| Table rows upsert / get | `POST …/rows/upsert`, `GET …/rows/:id` | yes | Tables grid already edits rows | shown | — |
| Files: download | `GET /files/:fileId/download` | yes | Knowledge → a file source's "Download" | build | p32-4-6 |
| Audit log | `GET …/audit-log` (cursor) | yes | Settings → Audit log, with filters | build (+ filter params) | p32-4-5 |
| Usage | none: `usage_daily` has no read API | — | Usage page | build (new endpoint, tests first) | p32-4-5 |
| Two-step: turn off | `POST /auth/mfa/disable` | yes | Account → Security | build | p32-4-5 |
| Sign out other sessions | `POST /auth/sessions/revoke-others` | yes | Account → Security | build | p32-4-5 |
| Agency detail | `GET /agencies/:id` | yes | Workspaces (agency) | build | p32-4-6 |
| Revoke a member's client access | `DELETE /agencies/:id/clients/:ws/access/:memberId` | yes | Workspaces → client → access | build | p32-4-6 |
| Model keys | — | — | none, by ADR-088 | out of scope | — |
| Billing, plans, upgrade | — | — | another session (Back Office plans) | out of scope | — |

Older open PRs touched these screens before ADR-079: #115 (conversations and trace steps), #126/#127/#129 (evals). Their screens rendered the workflow canvas and span traces. They are not reused as code: their data no longer exists for agents. Their ideas are reused: the filter set and the transcript-beside-steps layout from #115, and the pass/fail matrix of #127 for the evals follow-up.

## Navigation proposal

The rail stays as ADR-089 left it, with labelled rows (ADR-086). Rows are added only where a page has no home today; everything else is a view or a tab on an existing page.

```
Agents
  ── this agent ──            (only while one is open)
  Knowledge
  Tables
  Integrations
  Conversations               views: Conversations | Runs        (no new row)
  Versions                    NEW row: history, compare, roll back, restore
  Settings                    NEW row: Secrets | Export
──────────
Usage                         NEW row: the "Analytics" row ADR-089 left out for lack of a screen
Team
Workspaces                    + agency detail and client access
Settings                      tabs: General | Members | API keys | Models | Audit log (NEW)
(account menu) Security       + turn off two-step, sign out other sessions
```

Why this shape:
- **Versions is a row**, not a tab of Settings: rolling back is the first thing a builder looks for after a bad publish, and the Publish dialog links to it.
- **Conversations keeps one row** with two views. A conversation is the thread; a run is one turn of it. Opening a conversation shows its transcript, and each answer opens its run's timeline in the inspector.
- **Usage is a workspace row**, because it spans agents.
- **Audit log is a Settings tab**, because only owners and admins have `audit.read`. The tab is hidden for everyone else.
- With an agent open, the rail has 9 rows plus 2 headings: fewer than the ADR-089 reference's 11.

The rail rows are an ADR-089 decision, so this change is written up as **ADR-099 (proposed)**.
