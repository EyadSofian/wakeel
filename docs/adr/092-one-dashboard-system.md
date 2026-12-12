# ADR-092: One dashboard system for the Studio and the Back Office

**Status:** proposed (2026-12-12). Waits for Eyad's written OK.
**Owner input:** on 2026-12-12 Eyad sent a dashboard reference and asked that every page of the Studio and the Back Office (the operator control plane at `/admin`) be rebuilt on one shared system. He asked for the composition and quality of the reference, at the level of ClickUp, in Wakeelk's own identity, so the result looks enterprise, premium and deliberate rather than AI-made.
**Supersedes:**
- ADR-084 §"One sidebar system": the quiet grey column with white raised rows.
- ADR-089 §"Sidebar": the visual treatment only. Its rows, their order and the routes stay.
- ADR-080 §"home": the workspace hero tile and the card grid as the home's only content.

**Keeps:**
- ADR-082: glass on floating surfaces, and light only on work that is running.
- ADR-084: light is the default theme.
- ADR-086: labels everywhere, the motion tokens and the catalogue.
- ADR-088: no key fields anywhere.
- ADR-089: the Build layout, top bar, canvas, inspector and dock.

**Changes:**
- design system §2.1: a dark navigation surface;
- §2.3: frame and widget sizes;
- §4: new shared components;
- §5.4: the workspace home;
- §8: one more allowed decoration, for checklist question 2.

## Context

The two control surfaces grew apart.

**The Studio:**
- The sidebar is a grey column with white rows (ADR-084/089).
- The home is a workspace hero tile and a grid of agent cards (ADR-080).
- Each other screen draws its own header, its own cards and its own tables:
  - `PageHeader` is in `apps/studio/src/shell`;
  - `wk-dashboard-table`, `wk-activity-panel` and `wk-agent-card` are in `packages/ui/src/dashboard.css`;
  - one-off rules live in a 2 200-line `apps/studio/src/styles.css`.

**The Back Office:**
- It has its own shell (`bo-sidebar`, `bo-tile`) in `apps/back-office/src/styles.css`.
- It has an inline `style={{ maxWidth: "48rem" }}`, which CLAUDE.md §6 forbids.
- It has no stat cards, no chart and no table styling beyond plain markup.

**Dead code in the shared package:** `dashboard.css` still carries a 72 px `wk-rail` (with `--rail-*` tokens and `--size-rail-*` sizes) that no component renders any more. Only a motion test still points at it.

**What the reference contributes:**
- a dark rail whose active item is cut into the content edge as a curved notch;
- a greeting header with segmented actions, search and the date;
- bold stat cards (a big number, a caption, an icon tile, a soft shape in one corner);
- a dashed "add" placeholder;
- one highlighted plan card;
- a chart card with pill-shaped value markers and a floating tooltip;
- a progress card;
- a table card with coloured type tiles;
- a floating segmented switcher at the bottom.

**What the reference must not bring:**
- its lime and orange palette (CLAUDE.md §9: no second accent colour);
- an unlabelled icon rail (Eyad, 2026-12-12, on ADR-086: "the sidebar looks very hard, I don't even understand it");
- widgets with nothing behind them: notifications, weather, "track time" (ADR-089 rule: leave out what does not exist rather than draw it).

## Options

**A. Restyle each app on its own.** Fast per page, and it is how the drift happened. Rejected.

**B. Copy the reference: an icon-only rail and its colours.** Rejected:
- it brings back the unlabelled rail Eyad rejected;
- it adds a second accent colour.

**C. One shared frame and widget set in `packages/ui`, in Wakeelk's tokens, used by both apps (recommended).** The reference's composition carries over (the notch, the greeting, the stat row, the chart, the floating switcher). Labels, colours and data stay Wakeelk's.

## Decision

Option C.

### 1. Frame

`DashboardFrame` (packages/ui) has two parts:

- **The navigation surface:** a dark column (`--frame-rail`) on the start side, in both themes. It is the only dark surface in the light theme.
- **The content:** the canvas colour, scrolling on its own.

The navigation surface:

- **Labelled.** It is 232 px wide (`--size-frame-rail`), with 40 px rows (`--size-frame-row`): an icon and a 14 px label.
- **Collapsible** to a 76 px column of icons (`--size-frame-rail-collapsed`), with tooltips and accessible names. The choice is remembered (the existing `wakeel-studio-sidebar` key). The collapse control is the last row of the column, above the person (a 76 px column has no room for the mark and a button side by side in the brand row).
- **Active row, the notch.** The active row takes the canvas colour and runs into the content edge. Its top and bottom corners curve outward into the dark column.
  - The concave corners are two pseudo-elements: a radius plus a solid box-shadow in the canvas colour. That is a shape, not elevation, and it uses no gradient.
  - In RTL the notch mirrors.
  - Collapsed, the active icon sits in the notch as a canvas-coloured tab: the reference's look.
- **Theme.** In the light theme the column is `--neutral-950`. In the dark theme it is `--neutral-850`, lighter than the `--neutral-950` canvas, so the notch still reads as a cut.
- **Contrast.** Text and icons use `--frame-rail-text` (≥ 4.5:1) and `--frame-rail-text-active`. `pnpm ui:contrast` checks both on the rail in both themes.
- **Layout.**
  - Top: the brand mark, then the workspace switcher as a dark card.
  - Middle: groups of rows.
  - Bottom: the person, with their role and a menu (theme, language where the app has it, sign out).

### 2. Header

`DashboardHeader` (packages/ui) sits inside the content, not as a separate bar.

- **Start side:**
  - on a dashboard (Studio Agents home, Back Office Overview): a greeting ("Good evening, Nour") and a sub-line;
  - on any other page: its title and one line of context;
  - when a page sits under another (agent pages, settings tabs, a workspace in the Back Office): a breadcrumb above the title.
- **End side:**
  - a **segmented action group** (`SegmentedActions`, at most three: for example "Agents · + New agent");
  - a **search** field where the page has something to search;
  - a **date chip** on dashboards only (the person's own clock, `Intl.DateTimeFormat` in the page's locale). The reference's weather and clock are left out.
- **Left out:** a notification bell. Nothing behind it exists.
- **Build:** ADR-089's top bar is unchanged. Build is a workspace, not a dashboard.

### 3. Widgets

All widgets are in `packages/ui/src/dashboard/`, with styles in `dashboard.css`. All of them take real data, and none renders a number it was not given.

**`Card`**
- The base surface: `--bg-surface`, a hairline border and `--radius-xl` (18 px).
- 24 px padding (`--space-8`).
- No shadow, unless it lifts under the pointer (ADR-033).

**`StatCard`**
- An icon tile, then a value at `--font-size-stat` (40 px, semibold, tabular), then a caption, then a trend line.
- One **corner shape**: a static SVG arc in the tile's tint at the card's end-top corner.
  - It is the one new allowed decoration for checklist question 2. It is a single flat tint, not a gradient, glow or blur.
  - It is `aria-hidden` and hidden under `prefers-reduced-transparency`.
- Tile tones:
  - `accent` (turquoise subtle tile, turquoise icon);
  - `ink` (`--neutral-950` tile, white icon, the reference's black tile);
  - `neutral`.
- No other hues.

**`AddCard`**
- A dashed `--border-strong` placeholder with a round + button: the reference's "Add new widget".
- It only renders when it starts something real (New agent, Invite, Add knowledge).

**`FeatureCard`**
- The one highlighted card on a page: a solid `--accent` surface with `--text-on-accent` ink (≥ 4.5:1).
- It shows the workspace's plan and its next step (the plan's name, what it includes, and "Compare plans" when there is a page for it).
- One per page at most.

**`ChartCard` with `LineChart`**
- A daily series as a smooth line.
- **Pill markers** for the day values: dark pills with white numbers, the reference's "8h" markers.
- A hairline day axis.
- A **tooltip card** that floats on hover or focus (`--shadow-pop`, so it floats).
- A second series is allowed only for a status (errors in `--error`).
- Keyboard: arrow keys move between days, and the tooltip follows focus.
- The geometry is pure and unit-tested (`chart-geometry.ts`).

**`ProgressCard` with `ProgressRow`**
- Labelled bars from `used` and `limit`, for example plan usage from `GET /v1/workspaces/{ws}/quota` (`QuotaStatus`).
- A row with `limit: null` reads "No limit" and draws no bar.
- At 80 % the bar takes `--warning`, and at 100 % `--error`: a status, so status colour is allowed.

**`TableCard`**
- A card with a title, an icon, actions, and a table inside (`Table`, `THead`, `Th`, `Tr`, `Td` unchanged).
- The first column may lead with a **type tile** (`TypeTile`, the same three tones as `StatCard`).

**`FloatingSwitcher`**
- The bottom floating segmented control: a dark pill, `--shadow-pop`, centred over the content.
- Used only where a page has two or three views of one thing, for example:
  - Studio home: Overview / Agents / Archived;
  - Back Office workspaces: Active / Pending.
- Arrow keys move between views (radio-group semantics).

**`EmptyState`, `Skeleton`, `Badge`, `Banner`:** unchanged APIs. Empty states inside a card centre in the card. Every widget takes a `loading` prop and draws its own skeleton.

### 4. Tokens

The full list, added to `tokens.css`. Sizes are on the 4 px grid.

- **Colour:**
  - `--frame-rail`, `--frame-rail-hover`, `--frame-rail-card`, `--frame-rail-border`;
  - `--frame-rail-text`, `--frame-rail-text-muted`, `--frame-rail-text-active`;
  - `--widget-shape` (the corner tint);
  - `--chart-line`, `--chart-grid`;
  - `--chart-pill`, `--chart-pill-ink`.
- **Size:**
  - `--size-frame-rail` 232, `--size-frame-rail-collapsed` 76, `--size-frame-row` 40;
  - `--size-notch` 16 (the radius of the curve);
  - `--size-stat-shape` 96;
  - `--size-chart` 240;
  - `--size-progress` 8;
  - `--size-switcher` 44.
- **Type:** `--font-size-stat` 40 and `--line-height-stat` 48.

The old `--rail-*` colours, `--size-rail`, `--size-rail-item` and `--size-rail-marker` are removed, together with the dead `.wk-rail*` rules.

### 5. Motion

No new motion tokens. ADR-091's open PR touches `motion.ts`, and nothing here needs a new one. The existing tokens cover everything:

- The notch slides between rows with `--duration-slow` and `--ease-out`.
- Widgets enter with `wk-build-in` and `--motion-build-step`.
- The tooltip fades in with `--duration-fast`.
- The floating switcher's thumb moves with `--duration-base`.
- With reduced motion, all of it is the 80 ms colour change.

### 6. Pages

| App | Page | Change |
|---|---|---|
| Studio | Agents home | The dashboard (details below). |
| Studio | Knowledge, Tables, Integrations, Conversations, Settings tabs (General, Members, Models, API keys), Agency | Same frame; `DashboardHeader`; lists become `TableCard`; summary numbers become `StatCard` where the screen already had them. |
| Studio | Build, Test | ADR-089 unchanged inside the content; only the frame changes. |
| Studio | Create / vibe build | Waits for PR #257 (ingestion stages) to merge, then takes the frame and header. |
| Studio | Auth screens (sign in, sign up, recovery, 2FA, verify, invite, new workspace) | Keep ADR-066's brand panel and form; they share the header type scale and the card radius. They have no frame (no workspace yet). |
| Back Office | Every page | Same frame (dark navigation, notch, labelled rows, person at the bottom with role, theme and language). |
| Back Office | Overview | The operator dashboard: `StatCard`s for the numbers its API returns, and `TableCard`s for pending items. |
| Back Office | Users, Workspaces, Admins, Audit, Pending | `TableCard`. |
| Back Office | Workspace detail | Breadcrumb, `StatCard`s and `ProgressCard`. |
| Back Office | Its gate screens (signed out, MFA, denied) | `Card` instead of an inline-styled tile. |

**The Studio Agents home:**
- The greeting header with "Agents · + New agent" and the date.
- A stat row:
  - Live agents;
  - Messages this week, with the change;
  - Errors this week, with the change;
  - the plan `FeatureCard`.
- The 14-day messages `ChartCard`, beside the plan usage `ProgressCard`.
- The agents `TableCard` (or the existing card grid), the dashed New agent `AddCard`, and Recent activity.
- A `FloatingSwitcher`: Overview, Agents, Archived.

### 7. Review

Every page is reviewed with the §8 loop: all 19 questions, the empty, loading, error and RTL states, light and dark, 1440 and 1280.

Each page also gets a score table in `docs/design-reviews/p27-*`, from 0 to 10 per gate, each with measured evidence:
- Enterprise quality;
- Best practices;
- Performance;
- Security;
- DRY;
- Clean code;
- Shared components and design.

A page is done at ≥ 9 on every gate. A score that was not measured is written as "not measured", never as a pass.

## Consequences

- **Baselines.** Every Studio baseline changes (the frame is on all of them) and is re-shot. The Back Office gets screenshot tests for the first time (`apps/back-office/tests/shots.spec.ts`, on a mock API like the Studio's).
- **Both apps' CSS shrinks.**
  - In `apps/studio/src/styles.css`, the sidebar, home-card and activity rules move into or are replaced by `packages/ui`.
  - In `apps/back-office/src/styles.css`, the `bo-*` shell rules go.
  - In `dashboard.css`, the dead `wk-rail` rules go.
- **Checklist.** Question 2 accepts exactly one more decoration: the stat card's corner shape.
- **The dark column** is a deliberate break from "neutral greys only" for navigation chrome. It is a neutral, not a hue, so the turquoise stays the only colour that speaks.
- **Search.** A workspace-wide search that jumps between agents and pages (§5.15 command palette) is not part of this ADR. Until then the header's search filters the page it is on, and pages with nothing to filter show no search.
- **Open PRs.** Work that touches `motion.ts`, `packages/ui/src/conversation/*` (#256), `CreateAgent.tsx`, `VibeBuild.tsx` or the vibe rules in `styles.css` (#257) waits for those PRs, or is rebased on them first.
