# Design review: p32-1, room on the agent page (ADR-101)

**Request:** Eyad, 2026-12-13:
1. The agent page is crowded because two sidebars are open at once.
2. Every pane there should be resizable with the cursor, with nothing removed.
3. The admin / theme / language box at the foot of the column is in the wrong place and looks weak.

**Screens:**
- Studio, every screen (`agents-shots`, `rail-shots`, `rail-account-shots`, `layout-shots`, `shots`, `content`): light and dark, 1440 and 1280, every state including `rtl`.
- New sets:
  - `layout/build-folded-*`, `layout/build-unfolded-*`, `layout/build-resized-*` (handle hovered), `layout/test-resized-*` (handle focused), in LTR and RTL, light and dark;
  - `account/menu-*`, the menu in the top bar.
- Back Office, every screen, plus `account/menu-*`.
- Totals: 613 Studio shots and 161 Back Office shots (main's new plan screens included), after merging main. Every baseline refreshed.

**Images** (`p32-1/`):
- `build-folded-ltr-light.png`: Build with the column folded, every zone open.
- `build-resized-rtl-dark.png`: every pane widened, in Arabic, with the inspector's handle hovered.
- `menu-rtl-light.png`: the person's menu dropping from the avatar at the top left in Arabic.
- `back-office-menu-ltr-dark.png`: the same controls in the Back Office.
- `theme-swap-frames.png`: the theme button at 0/25/50/75/100 % of its swap, in dark.

## Pass 1

| # | Check | Result | Evidence |
|---|---|---|---|
| 7 | Truncation, overlap | fail | `layout/build-resized-rtl-dark`: with the trace dragged to 340 px, the dock's chat column was about 225 px wide. Its header ("Test agent · Chat · Execution trace") ran into the trace's own "Execution trace" heading. |
| 14 | Meaningless space | fail | `agents-home/*`: on a page without a breadcrumb, the new top line held only the three controls, which left an empty band about 72 px tall above the greeting. |
| 19 | Weakest element | fail | `layout/build-unfolded-rtl-light`: when the column unfolded on Build, the canvas narrowed but the graph kept its old fit, so the `orders` card was cut off at the canvas edge. The same timing made the RTL dark baseline differ between runs. |
| 15 | RTL | pass | In Arabic the controls sit top left (`agents-home/rtl-*`, `layout/*-rtl-*`), the menu drops to the left (`account/menu-*-rtl-*`), and the inspector's handle is on its right edge. Dragging right widens it (layout spec, "in Arabic the handles mirror"). |

Fixes after pass 1:
- **Dock overlap.** The dock's chat column keeps `--size-picker` (320 px), and the trace is capped at 50 % of the dock.
- **Empty band.** At the top of a page, the header's top line sits 16 px from the edge instead of 32. Its controls now line up with the column's brand row, and the greeting moved up 16 px.
- **Graph fit.** When the canvas changes width (the column folding, a pane dragged), Build fits the graph again, unless the person has panned or zoomed since the last fit (`useAgentFit` `refit`).

## Pass 2

| # | Check | Result | Evidence |
|---|---|---|---|
| 7 | Truncation, overlap | fail | The pass 1 fix had also set `overflow: hidden` on the dock's chat column. That half-clipped the dock's collapse caret at the column's end edge (`layout/build-unfolded-ltr-light`). The 320 px minimum alone prevents the overlap, so the overflow rule was removed. |
| 14 | Meaningless space | pass | `agents-home/rtl-dark-1280`: the controls sit at the same height as the "Wakeelk" brand row, and the greeting starts one line lower than before, not two. |
| 19 | Weakest element | pass | `layout/build-unfolded-*`: the graph is centred in the narrower canvas with every card whole. |

## Pass 3

| # | Check | Result | Evidence |
|---|---|---|---|
| 7 | Truncation, overlap | fail | With the overflow rule gone, the caret still ran under the trace column's border at a 344 px chat (`layout/build-unfolded-ltr-light`, column unfolded). Main's `agent-build-add-default-light-1440` shows the same, so this predates the change. Fix: below 400 px the dock's "Test agent" heading becomes screen-reader text, as Reset's label already does; the section keeps its "Test agent" label. |

## Pass 4

| # | Check | Result | Evidence |
|---|---|---|---|
| 1 | Accent use | pass | Accent appears on the resize handle's line on hover, focus and drag (`layout/build-resized-*`, `layout/test-resized-*`), on focus rings, and on Publish. The language switch marks its choice with a muted fill, not the accent, so Publish stays the one accented action in the Build bar. |
| 2 | Decoration | pass | No gradient, glow or blur is added. The handle is a 2 px line on an 8 px transparent grab area. |
| 3 | Status colours | pass | Status colours appear only on Sign out (error, as before) and the run statuses. |
| 4 | Dark hierarchy | pass | `layout/*-dark`, `account/menu-*-dark`: the avatar is the muted round tile, the language switch's choice is one step lighter, and the menu is a raised surface with the pop shadow. This is the same order of weight as light, not an inversion. |
| 5 | Weights and sizes | pass | The controls use the small size at medium weight. The avatar's initials keep the monogram's semibold. Nothing is in caps; EN is an abbreviation, as in the reference. |
| 6 | Sentence case | pass | "Switch to the dark theme", "Theme, language and account", "Resize the inspector", "Resize the test panel". |
| 7 | Truncation, overlap | pass | `layout/build-unfolded-ltr-light` and `layout/build-resized-*`: the dock's tabs, Reset, caret and the trace heading are whole. A 1280 window with the widest panes keeps 240 px of canvas and no sideways scroll (layout spec). |
| 8 | Radii | pass | The controls and the language pill are fully round, like the header's other pills (`wk-segments`). The menu keeps its 14 px (`--radius-lg`). |
| 9 | Shadows | pass | Only the menu, which floats, has the pop shadow. The handles and controls have none. The avatar's hover ring is a 2 px solid ring, not a shadow. |
| 10 | 4 px grid | pass | 8 px between the controls (`--space-4`; the first draft used the 6 px half step, which ADR-097 keeps inside one control). 8 px from avatar to menu. A 16 px top line. A 40 px control height. |
| 11 | Card grid vs list | pass | Not affected: the change touches frame, header and pane edges only. |
| 12 | Icons | pass | Studio uses Phosphor sun, moon and shield. The Back Office uses lucide, its own set (as before). Both are 20 px in the bar. No emoji. |
| 13 | Selection and primary action | pass | On Build, Publish is the one filled button. The controls are quiet icons after a hairline (`layout/build-folded-ltr-light`). |
| 14 | Meaningless space | pass | See pass 2. With the person's card gone, the column's foot is empty. That is the column's own surface, not a gap in the content. |
| 15 | RTL | pass | See pass 1. The Arabic fixtures in the inspector, dock and graph render right to left in every `-rtl-` shot. |
| 16 | Names and errors | pass | Labels follow design system §3: "Account security", "Back Office", "Sign out". Each language is named in itself: "English", "العربية". No new errors: a drag never fails, and storage failures fall back to the starting size. |
| 17 | States | pass | Loading, empty and error shots of every screen show the top line with the controls (for example `agents-home/loading-*`, `agents-home/error-*`). The agent's loading state keeps the column folded, so nothing jumps when the draft arrives. Resized and folded panes have their own shots. |
| 18 | Focus ring | pass | `layout/test-resized-*`: the focused graph handle shows its accent line. The controls take the standard 2 px ring (`.wk-utility:focus-visible`). |
| 19 | Weakest element | pass | The Conversations page with a run open at 1280 still wraps its actions onto a second line (`agent-runs/default-*-1280`). That was already so before this change: the run panel takes 520 px. It can now be narrowed by dragging, which unwraps them. |

**Result:** pass, all 19, on pass 4.

## Motion

`apps/studio/tests/motion-layout.spec.ts` writes frames at 0, 25, 50, 75 and 100 % to `apps/studio/.motion/layout/`.

Four tests, all pass:
- **Column fold, normal:** measured on the frames, the column's width goes 232 → 137 → 95 → 80 → 76 px at 0/25/50/75/100 % of `--duration-slow` (200 ms, `--ease-out`). A per-frame sample of a natural fold only ever shrinks and never goes below 76 px. The graph's cards are on screen throughout, so there is no blank frame.
- **Column fold, reduced:** the same curve over 80 ms.
- **Theme, normal:** the moon turns away (90°) and shrinks as the sun turns in, over `--duration-base` (`swap` token). At 25 % both are visible mid-turn; from 50 % the sun is settled.
- **Theme, reduced:** the icons only cross-fade. `rotate` stays 0deg and `scale` stays 1, which the test asserts.

## Seven gates

## Agent page layout (p32-1)
- **Scope:**
  - the Studio frame (rail state, top bar), and Build, Test and Conversations panes;
  - the Back Office frame;
  - the shared `packages/ui` dashboard header, account menu, resize handle and tokens.
- **What was changed:** see ADR-101. The rail folds on the workbench, every agent-page pane is resizable, and the theme, language and account controls moved to the top bar.
- **Dead code removed:**
  - the menu's choice rows (`AccountMenuChoice`, `wk-account__choice`, `wk-account__segment*`);
  - the rail placement of the menu, with its `collapsed` and `meta` props;
  - `FrameNav`'s `footer` slot and `.wk-frame-nav__foot`;
  - `.wk-frame-card--quiet`;
  - `useSidebarCollapsed`, `roleLabel`, `UserMenu`;
  - six translation keys.
- **Shared code/components improved:**
  - `ResizeHandle`, `usePaneSize`, `PANES`, `FrameUtilities`, `ThemeSwitch` and `LanguageSwitch` live in `packages/ui`, used by both apps;
  - `DashboardHeader` draws the frame's controls itself, so no page passes them.
- **Functional fixes:**
  - the canvas re-fits when its width changes, so cards are no longer cut off after the column moves;
  - the dock's chat keeps its width.
- **Security checks:**
  - The Back Office entry is shown only when `/v1/admin/me` answers yes (`useAdminAccess`), as before. The server still checks every Back Office route, and a test covers the non-admin case.
  - Pane sizes are numbers clamped on read (`readSize`), so a tampered key cannot break the layout.
  - Nothing new is sent to the server.
- **Performance checks:**
  - No dependency is added; the resize code is about 250 lines.
  - Sizes are written to storage once per drag, not on every move.
  - The width changes are CSS custom properties on one element, so the panes re-render only themselves during a drag.
  - The graph re-fit is coalesced to one animation frame per resize.
- **Notes:** ADR-101 is proposed.

| Metric | Score /10 | Evidence |
|---|---:|---|
| Enterprise Quality | 9 | Every state is shot. Edge cases are covered by the layout spec: narrow windows, collapse by drag, a reload, corrupt storage (unit test), and the keyboard. |
| Best Practices | 9 | A WAI-ARIA window splitter with value, bounds and `aria-controls`; a WAI-ARIA menu; pure models with table tests; `useSyncExternalStore` for the rail. |
| Performance | 9 | See above. Measured with esbuild (minified, gzip, React external): the handle 1.5 KB, the controls 0.5 KB, the rail state 0.5 KB. That is about 2.5 KB before subtracting the menu code that was removed. |
| Security | 9 | No new trust in the client. The admin link is still gated by the server answer, and storage values are clamped. |
| DRY | 9 | One handle component and one size model serve eight panes. One set of controls serves two apps. Pane sizes come from one table that a test ties to the tokens. |
| Clean Code | 9 | The removals are listed above. Lint is clean apart from warnings already on main, and names follow the ADR. |
| Shareable / Shared | 9 | The Studio and the Back Office render the same `FrameUtilities` and menu. The handle is generic, with edge, spec and labels. |

Verdict: PASS.
