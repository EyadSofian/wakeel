# Design review: p27-3 / p27-5, the Studio on the ADR-092 dashboard system

**Scope:** every Studio screen. The work is in three branches:

| Branch | What it changes |
|---|---|
| p27-3 | The frame and the pages; Build's components panel and inspector |
| p27-5 | Create and the live build, on top of #257 |
| p27-2 | Shared widgets from `packages/ui` (the foundation) |

**Screens:**
- agents-home: default, empty, loading, error, rtl
- agents-archived
- agent-create, agent-vibe-building
- agent-build and its variants (add, architect, model, new, run, tool, tools)
- agent-test, agent-runs (Conversations)
- knowledge, tables, connections and connection detail (Integrations)
- settings: general, members, api-keys, models
- agency, not-found, error
- the auth screens

**Each screen is shot in:** light and dark, at 1440 and 1280.

**Shots:**
- Every screen: `apps/studio/.shots/<screen>/` from `pnpm studio:shots`, with baselines refreshed in `tests/__baselines__/`.
- Full-page views of the home: in this folder (`p27-3/`).

## Pass 1: home, frame, the other pages

| # | Check | Result | Evidence |
|---|---|---|---|
| 1 | Accent use | pass | Turquoise appears only on the primary New agent action, the add-card plus, the active row's icon, the chart line and its selected pill, and the plan card (ADR-092 FeatureCard, one per page). |
| 2 | Decoration | pass | The decorations are the stat-card corner shape (ADR-092's one new allowance), the plan card's two hairline curves and the 6–10 % chart fill. There is no gradient, glow or blur in the ADR-092 CSS, and `dashboard.test.ts` asserts it. |
| 3 | Status colour | pass | Green and red appear only on trend lines (good or bad change), the Live badge and meters at 80 % and 100 %. |
| 4 | Dark hierarchy | fail | The chart fill was a solid teal block in dark (10 % turquoise on `--neutral-900`). |
| 5 | Weights and sizes | pass | Weights are 400, 500 and 600. The stat size is the new `--font-size-stat` token from the ADR. Group labels are sentence case at 12 px, never all caps. |
| 6 | Sentence case | pass | "Messages this week", "Plan usage", "Recent activity", "This agent". |
| 7 | Truncation | fail | At 1440 the agents table was wider than its card: "Edited" was cut to "2 hours a" and the row actions were clipped. |
| 8 | Radii | pass | Cards, tables and stat cards use 18 (`--radius-xl`), the pills full, controls 10. |
| 9 | Shadows | pass | Only the floating switcher, the chart tooltip and a lifting card carry a shadow. The notch uses a solid box-shadow as a shape, documented in ADR-092 §1. |
| 10 | 4 px grid | fail | At 1280, four widgets did not fit (`--size-widget-min` 232), and New agent wrapped to a second row on its own. |
| 11 | Card grid vs table | pass | The overview lists agents in a table. Cards are an explicit view behind the switcher. |
| 12 | Icons | pass | Phosphor throughout the Studio, at 20 in rows and 16 in pills. There are no emoji. |
| 13 | Selected and primary | pass | The notch marks the page, the ink pill marks the view, and the only filled turquoise button is New agent. |
| 14 | Empty space | fail | The chart card had empty space under a fixed 240 px chart when the plan column was taller. |
| 15 | RTL | fail | Mixed English runs were reordered in the RTL interface ("of 50K 1,240", "hours ago 2"), and the ⋯ was clipped at the table's edge. |
| 16 | Names and copy | pass | Page titles match the column: "Integrations" not "Connections", "Conversations" not "Runs". The plan line uses the site's own "AI turns a month". Errors come from `errors.ts`. |
| 17 | States | fail | An all-zero week drew seven "0" pills. The loading monogram showed "?". The loading shot of the whole app is blank because the session is still pending. That last one also happens on main: the baseline before this work is blank too. |
| 18 | Focus ring | pass | The focus shot shows the 2 px accent ring on the frame row (outline inset) and on pills. The chart's focused day rings its pill. |
| 19 | Weakest element next to Linear | fail | The flush table clipped instead of scrolling, which looked unfinished. |

**Fixes made:**
- Dark `--chart-fill` lowered to 6 %.
- Table: the Edited column folded into the name's sub-line; Messages and Errors headers shortened (sr-only "last 7 days"); flush cards scroll on the x-axis.
- `--size-widget-min` set to 208, so four widgets fit at 1280.
- The chart now fills its card (`flex: 1`, with a minimum of `--size-chart`).
- `dir="auto"` added to the progress values, the activity times and the "Edited …" lines.
- An all-zero week now shows "No messages this week" with the reason. The activity endpoint counts live traffic only; checked in `agentActivity`.
- The monogram is blank while the name loads.
- The error shot now waits for the problem text, since a 500 is retried twice before it shows.

## Pass 2

All 19 pass.
- 4: the dark fill is now subtle (`home-dark-1440.png`).
- 7, 15: the table fits and RTL reads in order (`home-rtl-light-1440.png`).
- 10: four widgets at 1280.
- 14: the chart fills its card.
- 17: designed empty, error and loading widgets.

Still open, not made worse: the blank whole-app loading screen while the session loads. The baseline on main is identical. Follow-up: a frame skeleton in `RequireSession`.

## Build (Eyad, 2026-12-13: "the Add component part needs to be coloured nicely", "configuration, name, model need to be better")

Pass 1 found two problems:
- **Q7:** "Knowledge" overflowed the kinds pill at 272 px.
- **Q13:** the selected inspector tab was grey while the panel's tabs were ink.

Fixes:
- The kinds use `flex: 1 1 auto` with tighter padding.
- Inspector tabs take the ink pill.

Pass 2 passes all 19. The evidence is in `.shots/agent-build*/`:
- components are white cards with their category tile and the corner shape in the category tint (category colours belong to the node library, ADR-017);
- the inspector is a profile card, then titled cards (Agent, Instructions, Capabilities, Advanced; Request, Table and Knowledge for tools) with ink tiles;
- the capability rows have accent tiles;
- the provider mark is on an accent tile.

## Create and the live build (on #257)

Pass 1 found two problems:
- **Q10:** the website field and the drop zone collapsed to their content width. The cause was a dead `.wk-vibe-step` rule from ADR-081 that collided with the new class name.
- **Q13:** no row was active in the column on New agent.

Fixes:
- The field class was renamed (`wk-vibe-field`), and the dead ADR-081 rules (13 classes, 18 rules) were removed.
- Agents is now active on `/new-agent`.

Pass 2 passes all 19:
- the shared header with the Agents breadcrumb;
- each input led by its tile (accent, ink, neutral);
- each stage count is a small stat card, which takes the accent while it runs.

The ADR-082 glow stays only on the running stage.

## Pass 3: peer review (2026-12-13)

A teammate session reviewed the `agents-home` baseline and found three problems.

| # | Finding | Fix | Evidence |
|---|---|---|---|
| 13, 14 | The floating view switcher sat on top of the Agents card header and hid its "Last edited" control. | The switcher is now in its own band under the scrolling content (`AppShell` `dock`), so it covers nothing at any scroll position, width or direction. | `p27-3/home-before-review-light-1440.png` against `home-after-review-light-1440.png` and `home-after-review-rtl-1280.png` |
| 16 | The fixture contradicted itself: "Free plan" in the column, "Agency plan" on the plan card, and "Agents 4 · No limit" against "2 agents" in the header. | The column now reads the plan in force from `/quota`, the same source as the plan card and the usage card; the stored plan id is only a fallback. The mock is one workspace: plan agency, 2 agents used out of 2 listed, 4 members out of 4 listed. | After shots: "Agency plan" in both places, "Agents 2 · No limit", "Members 4 of 25" |

Result: all 19 pass after pass 3. All Studio shots were re-shot: 431 pass, plus the same 12 that also fail on main.

## Seven gates (each scored out of 10; the evidence is measured or the gate says "not measured")

| Gate | Score | Evidence |
|---|---|---|
| Enterprise quality | 9 | All three passes are above, including the peer review's switcher overlap and the contradicting fixture, both fixed with before and after shots. All 431 Studio shots run. The 12 that fail are the sign-up and forgot-password error shots, which fail on main too (`role=alert` never appears); a sibling session already recorded this. |
| Best practices | 9 | Roles are radiogroup on the switcher and meter on the progress rows. The chart has keyboard and arrow navigation in reading order. Every row is a real `<a>` with `aria-current`. The theme logic is one `useTheme` hook. |
| Performance | not measured | No profiling against main was run. Facts I have: the built CSS is 184 KB and the main JS 847 KB (`vite build`). The chart is SVG plus HTML, with no chart library added. The only new dependency is `react-dom` as a dev dependency of `packages/ui`, for tests. |
| Security | 9 | No new endpoint and no `dangerouslySetInnerHTML`. User, bot and model text renders with `dir="auto"`. The home reads only existing endpoints (`/agents/activity`, `/quota`, the audit log), which are already permission-checked; a 403 or 404 on quota hides the card. |
| DRY | 9 | The following moved into `packages/ui`: `initials`, the theme toggle (three copies became one), the page header, the frame, the widgets and `useQuota` (it was private to Agency). The Agency stat tiles are now `StatCard`. 510 dead CSS lines were removed in p27-3. |
| Clean code | 9 | `styles.css` is down from 2 187 to 1 900 lines. The unrouted `WorkspaceOverview.tsx` is deleted, along with the dead ADR-086 Build rules (`wk-edge`, `wk-drawer`, `wk-graph-toolbar`, …). The pure helpers (`workspaceDays`, `planSummary`, `chartGeometry`, `progressOf`) have unit tests. |
| Shared components and design | 9 | The plan has one source (`/quota`) for the column, the plan card and the usage card. Every Studio screen renders `DashboardFrame` + `FrameNav`. Pages use `DashboardHeader` through `Page` and `PageHeader`. Tables take the card radius from `Table`. `pnpm ui:contrast` passes 76 of 76 pairs. |
