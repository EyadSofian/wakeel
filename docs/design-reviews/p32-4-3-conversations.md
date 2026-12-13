# Design review: p32-4-3, Conversations (ADR-099 §5)

**Request:** Eyad, 2026-12-13: give the conversation-history API a Studio screen, with transcripts and traces.

**Scope:** Agent → Conversations gains two views:
- **Conversations**: live threads, with search, All / Problems / Handed off, and a transcript panel;
- **Runs**: every answer, as before.

Each answer in a transcript has an "Open run" link. It moves the panel to that run's timeline (the agent's trace: steps, model calls, tool calls, kb search, errors with code, title and fix, inputs and outputs), with a way back to the transcript.

The span-trace endpoints (`/turns/:id/trace`) stay without a screen. Agent turns do not write spans (ADR-099 §4), and their trace is the run timeline that already exists.

**Shots:** `tests/features-shots.spec.ts`, 36 images:
- `agent-conversations`: default, empty, loading, error and rtl;
- `agent-conversations-no-match`: default and rtl;
- `agent-conversations-run`: default and rtl.

Each is in light and dark at 1440 and 1280. `agent-runs` moved to `?view=runs`, and its 8 baselines were refreshed.

## Pass 1

| # | Check | Result | Evidence |
|---|---|---|---|
| 7 | Truncation | fail | At 1280 with a transcript open, the "Last message" column was cut at the card edge. The channel moved under the person's id, leaving three columns, and the table uses fixed layout so names truncate instead of dates. |
| 7 | Truncation | fail | The search placeholder "Search by name, id or message" was cut. It is now "Search name, id or text". |
| 15 | RTL | fail | The panel title stacked an Arabic name, aligned to the end, over a left-aligned phone number. The title is now the name alone (`bdi`). The id and channel moved to the meta line. |
| 13 | Selection | fail | After "Open run", the conversation's row lost its highlight. The run panel now remembers the conversation it came from. |
| 7 | Truncation | fail | The Runs table, with a run open at 1280, was cut after Result. This also happens on main. With a run open, Time, Tokens and When now leave the table: the panel shows the time and tokens, and When joins the subline. The table is fixed so text truncates. |
| 10 | Spacing | fail | The All / Problems fieldset, moved into the body, grew a taller box. It now sits in a flex row. |

## Pass 2

| # | Check | Result | Evidence |
|---|---|---|---|
| 1 | Accent | pass | The accent is used only on Publish, the active view, the active filter, the selected row and the "Open run" links. |
| 2 | Decoration | pass | None. The transcript uses the shared `MessageBubble`. |
| 3 | Status colours | pass | Handed off and Waiting for a tool are amber. The failed-answer icon is the error colour, with an accessible name. |
| 4 | Dark | pass | `agent-conversations-run/default-dark-1440` keeps the panel, the table and the bubbles distinct. |
| 5 | Weights | pass | Only shared type sizes. No all-caps text. |
| 6 | Sentence case | pass | "Handed off", "Open run", "Back to the conversation". |
| 7 | Truncation | pass | Names and channels truncate with an ellipsis inside fixed cells. Message text wraps in bubbles. |
| 8 | Radii | pass | Only shared components are used. |
| 9 | Shadows | pass | Nothing floats. |
| 10 | Grid | pass | The toolbar row is gap-4, and the sections are gap-5, the same as Versions. |
| 11 | Cards vs list | pass | Threads are a table, and the transcript is a list. |
| 12 | Icons | pass | Phosphor `MagnifyingGlass` and `WarningCircle`, at 16 px. |
| 13 | Selection | pass | The open conversation stays highlighted, including while its run is shown. |
| 14 | Empty space | pass | The panel's empty area under a short transcript is expected. |
| 15 | RTL | pass | `rtl-light-1280`: the views, filters, table and bubbles are mirrored. Mixed Arabic and English messages use `dir="auto"` through `MessageBubble`. Ids are isolated with `bdi`. |
| 16 | Copy | pass | The empty and no-match states say what to do: connect a channel, or clear the search. Errors use ProblemBanner. |
| 17 | States | pass | Empty, no-match, loading (skeleton rows) and error are all shot. The transcript has an "earlier messages" page and a "no messages" line. |
| 18 | Focus | pass | Rows are buttons. The search and filters are native controls with the shared focus ring (the same markup as the Versions focus shot). |
| 19 | Weakest element | pass | It is now the Runs view's English-only row copy ("Live · 1 tool call"), which predates this task. The new Conversations view is fully translated. A follow-up should move Runs' copy into the catalogue. |

## Seven gates

## Conversations
- Scope: the Conversations view, the transcript panel, the run hand-off, and the view switch.
- What was changed:
  - `ConversationsView.tsx` (list and panel);
  - `conversations-api.ts` (infinite queries, with a 15 s refresh of the first page);
  - `RunsScreen.tsx` now hosts both views; the `?view=` search param is validated with zod;
  - `useDebounced` (300 ms) for search.
- Dead code removed: the Runs-only header copy, now in i18n.
- Shared code/components improved: `MessageBubble` (ui) renders transcripts; `SidePanel` is reused, with a back action.
- Functional fixes: the Runs table no longer runs past its card with a run open.
- Security checks:
  - the server enforces `conversation.read`;
  - only live conversations are listed (the query filters `mode = 'live'`);
  - search input is trimmed and capped at 250 characters, the API's limit;
  - no message is rendered as HTML.
- Performance checks:
  - the search is debounced, so there is one request per pause;
  - lists are paginated at 30, transcripts at 50;
  - the panel fetches only the open conversation;
  - no new dependency.
- Notes: the rail's Conversations row now opens threads first. Runs is one click away, and the old link still works with `?view=runs`.

| Metric | Score /10 | Evidence |
|---|---:|---|
| Enterprise Quality | 9 | Every state is designed and shot. Search, filters and pagination work. The transcript links to the trace of each answer. |
| Best Practices | 9 | Typed search params. Infinite queries with keys per filter. `listParams` is unit-tested (5 tests, Arabic included). |
| Performance | 9 | Debounced search. Paginated lists. The view lives in the existing Runs route chunk. |
| Security | 9 | Read-only. Server-side RBAC and RLS (`withWorkspace`) are unchanged. Text is rendered as text. |
| DRY | 9 | Reuses MessageBubble, SidePanel, HeaderSearch, the segmented controls and the run timeline. |
| Clean Code | 9 | The list and panel live in their own file. RunsScreen only arranges views and the panel. |
| Shareable / Shared | 9 | `useDebounced` and the compact-table pattern (fewer columns while a panel is open) can be reused. |

Verdict: PASS.
