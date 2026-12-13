# ADR-098: Room on the agent page, resizable panes, and the controls in the top bar

**Status:** proposed (2026-12-13). Waiting for Eyad's review of PR p32-1.
**Owner input:** Eyad, 2026-12-13:
- the agent page is very crowded because two sidebars are open at once;
- every panel on the agent page should be resizable with the cursor, and nothing removed;
- the box at the foot of the column (Back Office, theme, language) is in the wrong place and does not look good.

**Changes:**
- ADR-089 §Layout: the app column folds on Build and Test; the panes' fixed sizes become starting sizes.
- ADR-092 §1: the person's card leaves the foot of the column; the table row "person at the bottom with role, theme and language" becomes "the theme, the language and the person's menu at the top end of the content".
- Design system §2.3: three sizes (`--size-touch`, `--size-resize-hit`, `--size-canvas-min`). §2.6: one motion token pair (`swap`). §4: three shared components.

**Keeps:**
- ADR-089: the zones, their order and their starting sizes (272, 360, 320, 256 px).
- ADR-092: the frame, the notch, the brand row's fold control, and the rows.
- ADR-097: the 20 px rhythm and the 4 px grid.

## Context

At 1440 px, Build showed five columns: the app column (232 px), the components panel (272 px), the canvas, and the inspector (320 px), with the test dock under the canvas. That left the canvas about 600 px, in the middle of two navigation-like columns. None of the panes could be resized, so a long instruction, a wide trace or the Architect's proposals could only be read by scrolling.

The theme and language choices were two rows inside the person's menu at the foot of the column. They were reached in two clicks and sat in a dark box that looked unlike the rest of the page.

## Decision

### 1. The column folds on the agent's workbench

Build (`/w/…/b/…`) and Test (`/w/…/b/…/test`) have panels of their own, so the app column folds to icons on its own there. Its width glides over `--duration-slow` (80 ms with reduced motion), and the canvas re-fits as it widens unless the person has panned or zoomed.

| Where | What the column shows |
|---|---|
| Any other page | the person's own choice (`wakeel-studio-sidebar`, ADR-086) |
| Build, Test | folded |
| Build, Test, after the mark is clicked | unfolded until the person leaves Build and Test |

The fold on the workbench never writes the person's choice. Leaving the workbench gives their own choice back. Every new visit folds again.

The Conversations, Knowledge, Tables and Integrations pages are lists with a dashboard header, not workbenches, so they keep the person's choice.

### 2. Every pane on the agent page is resizable

Each pane has a handle on its inner edge. The handle is an 8 px grab area (`--size-resize-hit`) with a hairline that turns 2 px and accent on hover, focus and drag. It has no shadow.

| Pane | Edge | Start | Min | Max | Folds |
|---|---|---:|---:|---:|---|
| Build: Add component | inline end | 272 | 240 | 440 | yes, it closes |
| Build: Architect | inline end | 360 | 300 | 560 | yes, it closes |
| Build: inspector | inline start | 320 | 280 | 520 | no |
| Build: test dock (height) | top | 256 | 160 | 560 | yes, to its bar |
| Build: execution trace | inline start | 272 | 200 | 440 | no |
| Test, Conversations: the run | inline start | 520 | 320 | 720 | no |
| Test: the graph (height) | bottom | 420 | 200 | 640 | no |

The start sizes are the ADR-089 tokens, and a test checks that they still agree. The canvas keeps at least `--size-canvas-min` (240 px). The panes also have percentage ceilings (40–60 % of their row, 70 % of their column), so a narrow window gives space back to the canvas instead of overflowing.

How the handles behave (the WAI-ARIA window splitter pattern):
- The handle is a focusable `role="separator"` with `aria-valuenow`, `aria-valuemin`, `aria-valuemax` and `aria-controls`.
- The arrow keys move it by 16 px, or by 64 px with Shift.
- Home and End go to the smallest and largest size.
- Enter and a double-click return to the starting size.
- Pointer and arrows both mirror in Arabic: a handle moves the way the arrow points on screen.
- A pane that can fold, dragged below half its minimum, dims and folds when it is let go. It reopens at the size it had before the drag, from the control that opened it.
- Sizes are kept per person in this browser (`wakeel-pane:<user id>:<pane>`). They are written when a drag ends, not on every move.
- The person sets the size, so it reaches the stylesheet as the custom property `--wk-pane-size`. This is the same mechanism as the notch's `--wk-notch-y`. Colour and spacing stay in CSS.

This is built in `packages/ui` (`ResizeHandle`, `usePaneSize`, `resize-model.ts`, about 250 lines), not with a library:
- The panes are fixed-size columns beside one flexible canvas, not a group of percentages.
- Each pane needs its own px bounds, its own fold behaviour, RTL mirroring and per-person keys.
- `react-resizable-panels` would have meant re-nesting Build's layout into its groups. Its percentages would have fought the token sizes, and it would have added a dependency.
- The arithmetic is pure and unit-tested.

### 3. The controls move to the top bar

The person's card and its menu leave the column entirely. The top end of every page's header holds three controls: top right in English, top left in Arabic.

1. **Theme:** a round icon button. It shows the theme it switches to, with a tooltip saying so. Its two icons trade places as they cross-fade, the outgoing one turning `swap.turn` (90°) and shrinking to `swap.scale` (0.5). With reduced motion they only cross-fade.
2. **Language:** a compact two-segment switch, **EN | ع**. Each segment is written in its own language, named in full for assistive technology and in its tooltip, with the current one raised.
3. **The person:** a round avatar that opens their menu, dropping below it to the bar's end. The menu has a header with the name and email, Account security, the Back Office (administrators only), and Sign out last.

**Why the Back Office is in the person's menu, not the bar.** It is a place a few people visit now and then, not a setting everyone changes. Products like GitHub and Vercel put such a link in the account menu. This keeps the bar three controls wide. In the Back Office, the same menu holds "Open the Studio".

**Where the bar is.** On dashboard pages, the header's first line is the top bar: the breadcrumb on the start side and the controls on the end side, with the title and the page's actions on the line below. On Build and Test, the controls close the context bar after a hairline. The frame provides them once (`FrameUtilitiesProvider`), and every header reads them, so no page passes them along.

**Sizes and focus.** The controls are 40 px (`--size-control-lg`), the height of the header's other pills, and 44 px (`--size-touch`) on a coarse pointer. They have the standard focus ring. The Back Office gets exactly the same controls through the same components.

## Consequences

- Build at 1440 now gives the canvas about 770 px instead of about 615 px, with every zone still open.
- Every dashboard page gains a 40 px top line. At the top of a page it sits 16 px from the edge instead of the page's usual 32, so its controls line up with the column's brand row.
  - On a page with a breadcrumb, the breadcrumb was already there and only moves up beside the controls.
  - On a page without one (the agents home), the greeting moves down by 24 px.
- The person's role is no longer shown in the column. The menu's header shows the name and email.
- The theme and language rows leave the menu. Neither app used anything else from the menu's choice support, so it is removed (`AccountMenuChoice` and the `wk-account__choice` and `wk-account__segment` styles).
- Every Studio and Back Office baseline is refreshed.
