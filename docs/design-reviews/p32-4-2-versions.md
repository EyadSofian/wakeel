# Design review: p32-4-2, agent Versions (ADR-099 §1)

**Request:** Eyad, 2026-12-13: give every working backend feature a Studio screen. Versions is the first.

**Shots:** `pnpm studio:shots --screen agent-versions` (`tests/features-shots.spec.ts`), 36 images:
- `agent-versions`: default with the live version open, plus empty, loading, error and rtl;
- `agent-versions-focus`;
- `agent-versions-rollback`: default and rtl;
- `agent-versions-restored`.

Each is in light and dark at 1440 × 900 and 1280 × 720.

## Pass 1

| # | Check | Result | Evidence |
|---|---|---|---|
| 7 | Truncation | fail | At 1280, with the panel open, the page title read "Versio…" because the agent's actions kept the row. Fixed in the shared header: the lead keeps 40 % of the row and the actions wrap under it (`dashboard.css`). This also fixes Conversations with a run open. |
| 7 | Truncation | fail | At 1280 in Arabic, the Status column was cut at the table's end edge. Fixed by moving the Live badge next to "Version n", which leaves three columns. |
| 15 | RTL | fail | "أُضيف 0 سطر وحُذف 1" read badly, because Arabic plural agreement cannot be done with one template. Replaced with a compact `+n −n` (green and red tokens, `dir="ltr"`) and a full sentence for screen readers. |
| 10 | Spacing | fail | "Live conversations use this version." sat on the button row with a different baseline. It is now its own line above the buttons. |

## Pass 2

| # | Check | Result | Evidence |
|---|---|---|---|
| 1 | Accent | pass | The accent is used for Publish, the active rail row and the selected table row only. Live is the success badge, which is a status. |
| 2 | Decoration | pass | No gradient, glow or blur. The confirm dialog uses the shared Dialog scrim. |
| 3 | Status colours | pass | Green and red appear only on Live, added, removed and the line counts. |
| 4 | Dark hierarchy | pass | `default-dark-1440`: the panel surface, table and canvas keep three distinct levels. |
| 5 | Weights | pass | Semibold for titles and the version label; regular elsewhere. No all-caps text. |
| 6 | Sentence case | pass | "Roll back to this version", "Restore into draft", "Changes in this version". |
| 7 | Truncation | pass | Long Arabic notes wrap (`whitespace-pre-wrap`). Item names in the change list use `break-words`. |
| 8 | Radii | pass | Only shared components are used: Table, Badge, Button, Dialog, Banner. |
| 9 | Shadows | pass | Only the dialog floats. |
| 10 | Grid | pass | The panel uses the inspector's 24 / 20 padding and gap-6 sections. Change rows are py-3 with hairline dividers. |
| 11 | Cards vs list | pass | Versions are a table and changes are a divided list, not cards. |
| 12 | Icons | pass | Phosphor `ClockCounterClockwise` is used for the rail row and roll back, and `ArrowCounterClockwise` for restore. Both are 16 px in buttons. |
| 13 | One-second read | pass | The live version carries a badge in the row and in the panel title. The panel's buttons are the only actions there. |
| 14 | Empty space | pass | The panel's lower half is empty only when a version has few changes. |
| 15 | RTL | pass | `rtl-light-1280`: the columns, panel and dialog are mirrored, and Arabic labels and names use `dir="auto"`. |
| 16 | Names and errors | pass | The dialogs say what moves and what stays ("Your draft does not change"). Errors come through ProblemBanner with a title and a fix. |
| 17 | States | pass | Empty explains how to make the first version. Loading shows three skeleton rows. The error state is shot. Long content is covered by the v3 notes and eight change rows. |
| 18 | Focus | pass | In `agent-versions-focus`, the ring is on the version 2 row button. |
| 19 | Weakest element | pass | It was the cramped header at 1280 (pass 1). Now it is the change list's plain "changed" for scalar fields: it does not show old → new values. That is deliberate (the instructions can be 40 000 characters), and Build shows the current value. |

## Seven gates

## Agent Versions
- Scope: the version API for agents, and the Versions screen with its rail row and the Publish dialog link.
- What was changed:
  - Reading, rolling back and restoring now work for agent versions. Tests came first: 3 of 5 failed before the fix.
  - Added a Versions screen with a panel that shows the change summary, and confirm dialogs.
  - The Publish dialog's done state gained "View history".
- Dead code removed: `toVersion` in `packages/db/src/repos/versions.ts`, replaced by `getStoredVersion`.
- Shared code/components improved: `SidePanel` (shell), now used by Runs and Versions. The dashboard header wraps its actions instead of truncating the title.
- Functional fixes: rollback used to throw `validation_failed` for every agent, and so did restore and reading one version.
- Security checks:
  - every route keeps `requirePermission` (`bot.read`, `bot.publish`, `bot.update`) and `withWorkspace`;
  - a two-tenant test returns 404 on list, read, rollback and restore;
  - the buttons hide without the permission, and the server enforces it anyway.
- Performance checks:
  - the screen is lazy (`lazyRouteComponent`) and preloaded in idle time like its siblings;
  - versions are immutable, so `useVersion` uses `staleTime: Infinity`;
  - the list is cursor-paginated at 20;
  - the diff is a pure function over two specs, with no new dependency.
- Notes:
  - the rail's labels stay English like their siblings (the rail is not translated yet);
  - the screen itself is in English and Arabic.

| Metric | Score /10 | Evidence |
|---|---:|---|
| Enterprise Quality | 9 | Every state is designed and shot. The actions confirm first, and say what happens to the draft and to live conversations. Pagination is in place. |
| Best Practices | 9 | Tests came first for the API. Data is parsed with contract zod schemas. Mutations invalidate the right keys. The store is updated through its own commands (`setPublished`, `replace`). |
| Performance | 9 | A lazy route chunk. Immutable versions are cached forever. At most three requests per open version (the version, the one before it, and that one's spec). |
| Security | 9 | Backend permission checks are unchanged. The two-tenant test passes. No client-only gating. |
| DRY | 9 | SidePanel removed duplicated aside markup. The reference check is the same `agentReferenceIssues` that publish uses. |
| Clean Code | 9 | The model, the API hooks, the screen and the messages are in separate files. Comments explain why. |
| Shareable / Shared | 9 | It uses only ui primitives. SidePanel and the header fix serve every list page. |

Verdict: PASS.
