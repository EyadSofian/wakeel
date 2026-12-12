# p24-2 Build after the 2026-12-12 reference (ADR-089)

**Screens.** Build and its states. Shots come from `apps/studio/tests/agents-shots.spec.ts`, in light and dark, at 1280 and 1440:

| Shot | States |
|---|---|
| `agent-build` | default, loading, error, rtl |
| `agent-build-run` | default, rtl. One test message, with the trace and the lit graph |
| `agent-build-add` | components panel on Tools, at 1280 where it starts closed |
| `agent-build-architect` | Architect tab with a proposal |
| `agent-build-tool` | default, rtl. A tool selected, Inputs tab present |
| `agent-build-model` | Model list open |
| `agent-build-tools` | canvas Tools tab |
| `agent-build-new` | empty: an agent with no parts |

The sidebar changed on every screen, so every other shot was re-shot too (`pnpm studio:shots`).

**Motion.** `.motion/agent-build/` holds the card cascade and the components panel slide, at normal and reduced motion.

**Comparison.** `docs/design-reviews/p24-2/side-by-side.png` shows the reference next to `agent-build-run` light 1440.

**Fixtures.** The default data is Arabic: an Arabic agent name and instructions, plus Arabic starters and Arabic test messages. Tool names are English snake_case, so every shot also checks mixed text. The rtl state mirrors the whole interface.

## First pass

| # | Check | Result | Evidence |
|---|---|---|---|
| 1 | Accent use | fail | Three things used the accent with no selection, status or primary action behind them: the graph's lines and their end dots, the outlined Test button, and the main agent card's ring even when another part was selected |
| 7 | Truncation and overlap | fail | At 1440, part cards cut their names mid-word ("returns_help…", "talk_to_hum…") because the ⋯ button took 28 px on every card. The panel's Close button was pushed outside the panel and hidden under the canvas (found by the motion test, which could not click it). At 1280 the canvas tabs clipped "Settings" and the dock's "Execution trace" tab wrapped |
| 7 | Truncation and overlap | fail | The minimap covered the last card at 1440, and at 1280 RTL the main agent was cut off at the top, because fitting was clamped at 60 % |
| 8 | Radii | fail | Canvas card tiles were circles while panel and inspector tiles were rounded squares, so one part looked different in two places |
| 9 | Shadows | fail | The selected segment of the panel switch and the dock tabs carried `shadow-node`, though neither floats |
| 15 | RTL | fail | Durations in the trace read "ms 380" and "s 3.9", and the chat's "3.9 s · show this run" reversed, because the numbers took the page's direction. English row descriptions in the panel truncated at their start |
| 17 | States | fail | The loading shot was blank. It was taken before the skeleton drew, and the baseline on main was blank too. Build also had no empty-state shot |
| 19 | Unconsidered element | fail | The Model list opened as a floating menu inside the inspector's scroll area. Its top was cut off, so only two of the plan's models showed, and the inspector text showed through below it |

## Fixes

- **Accent (1).**
  - Lines and end dots are now `--border-strong` and `--text-tertiary`. Only lines to parts a run used take the accent, which is a status.
  - Test is a plain secondary button.
  - The main card's lead style is a stronger neutral border. Its accent ring now shows only while it is selected, and it is selected when Build opens.
- **Card names (7).** A part's ⋯ sits over the end of the card and shows on hover, focus or selection. The name gets the full width, and "talk_to_human" now fits. The main card keeps run and ⋯ visible and is 48 px wider for the agent's name.
- **Panel header (7).** The panel switch lost its icons, so "Add component", "Architect" and × fit in 272 px.
- **Narrow canvas (7).** The canvas column is a size container:
  - under 640 px the tabs drop their icons; under 470 px they show icons only, and each keeps its name as an `aria-label`;
  - in the dock, headings and tabs do not wrap, and under 520 px Reset keeps its icon only.
- **Fit (7).**
  - Fitting leaves 120 px under the cards for the minimap.
  - Row drop is now 124 px and the minimum fit zoom is 0.5.
  - The graph refits when the panel, the dock or full screen opens or closes.
- **Radii (8).** All part tiles are `--radius-md`, on the canvas, in the panel and in the inspector.
- **Shadows (9).** Selected segments use a hairline border and the surface colour. There is no shadow.
- **RTL (15).**
  - Durations render inside `<bdi dir="ltr">`.
  - The chat footer button is `dir="auto"`.
  - Panel descriptions are `dir="auto"` and clamp to two lines rather than truncating.
- **States (17).**
  - The loading shot now waits for the "Loading the agent" status.
  - New `agent-build-new` shows an agent with no parts: only the main card on the canvas, and "No tools yet" with Add tool in the Tools tab.
- **Model list (19).** The list now opens in the form's flow under the field, so nothing can clip it, and it closes on Escape or an outside click. The plan's models all show, with the platform note under them.

## Second pass

| # | Check | Result | Evidence |
|---|---|---|---|
| 1 | Accent use | pass | The accent appears only on: Publish (the one primary), the active canvas tab, inspector tab and dock tab text, the selected card's ring, the pressed tool in the strip, switches that are on, the "All" chip, and the Saved / focus ring. Category tints stay on tiles and the minimap |
| 2 | Decoration | pass | No gradient, glass or blur was added. The only glow is ADR-082's working-part light while a run is live. The main card no longer uses the radial halo (`wk-node-main` is not used on Build) |
| 3 | Status colours | pass | Green appears only on finished trace steps and the Published badge, red only on a failed step, amber only on the issues banner |
| 4 | Dark hierarchy | pass | In `agent-build-run` rtl-dark-1280, the panel, inspector and dock sit on `bg-surface` above the `bg-canvas` canvas, and cards keep their hairline. Muted text stays below primary text |
| 5 | Weights and sizes | pass | Titles are semibold title or body, kinds and descriptions are small, and chips and the provider mark are micro. Nothing is all caps or tracked |
| 6 | Sentence case | pass | "Add component", "Test agent", "Execution trace", "Search knowledge before answering", "Full-screen test", "Fit to screen" |
| 7 | Truncation and overlap | pass | At 1440 every part name shows in full. At 1280 the canvas shows icon tabs, and no control is clipped. The minimap sits under the cards. Long Arabic instructions scroll inside their box, which is capped at four control heights |
| 8 | Radii | pass | Cards and the parts table use 14. Panel rows, tiles and the minimap use 10. Inputs, the model field, canvas controls and the strip's buttons use 8. Chips are full |
| 9 | Shadows | pass | Shadows appear only on things that float: the tool strip, the minimap, menus, and the canvas cards (nodes, ADR-033) |
| 10 | Spacing | pass | Everything is on the 4 px grid. The panel, inspector and dock headers use the same 20 px inline padding and the same 44 px header height |
| 11 | Card grids | pass | The catalogue is a list of rows, not cards. The canvas Tools and Knowledge tabs are one bordered table |
| 12 | Icons | pass | All new icons are Phosphor at 16 or 20 px. The provider mark is a letter, not a third-party logo (ADR-089). No emoji |
| 13 | Selection and primary action | pass | The selected part has the accent ring and its name heads the inspector. Publish is the only filled button |
| 14 | Empty space and cramping | pass | At 1440 the canvas is 600 px wide and the graph fits at 64 %. The dock's empty state centres its text and starter chips. Strip buttons are 32 px targets |
| 15 | RTL | pass | `agent-build` rtl and `agent-build-run` rtl-dark-1280 mirror all four zones. Durations read "380 ms". The minimap moves to the bottom left. The panel slides in from the right. Arabic names and messages render right to left |
| 16 | Names and errors | pass | Names follow §3 ("Publish", "Test", "Add component"). The error state shows the problem banner ("Something went wrong on our side", then the fix). A failed step shows the run error's title in red under the step |
| 17 | States | pass | Covered states: default, loading (skeleton), error (problem banner), empty (`agent-build-new`), long content (Arabic instructions, five parts), RTL, live run (`agent-build-run`) and the model list |
| 18 | Focus ring | pass | In `agent-build-run` the dock's message box has focus and shows the 2 px accent ring |
| 19 | Unconsidered element | pass | None found on the second pass. The one weak spot, the provider mark being a letter rather than a logo, is deliberate (no third-party marks) and recorded in ADR-089 |

## Motion

- **Card cascade.** Delays are `index × build.each` (70 ms) up to `build.maxItems`, and each card takes `duration.slower`. Under reduced motion, every card has delay 0 and takes 80 ms. Checked by `motion-build.spec.ts` "build sequence".
- **Components panel.** It slides from the start edge by `--motion-rise-card` over `--motion-drawer` (280 ms), checked against `build.drawer.visualDuration`. Under reduced motion it is an 80 ms opacity change with 0 px travel. Frames at 0 / 25 / 50 / 75 / 100 % show it fading in and settling with the × visible.

## Third pass: design-system review of `agent-build-default-light-1440` (2026-12-12)

| # | Check | Result | Evidence |
|---|---|---|---|
| 14 | Empty space and cramping | fail | The canvas opened at 64 %, so card titles read at about 9 px. The reference opens at 100 % with 40 px tiles and 15–16 px titles |
| 7 | Truncation and overlap | fail | The test dock ran under the inspector too, so "Capabilities" sat under the fold and the inspector scrolled behind the dock |
| 17 | States | fail | The dock's empty chat sat against its tabs, and its long line wrapped badly. The starters floated apart from it |

### Fixes

- **Cards at full size.**
  - Fitting never goes below 90 %. What doesn't fit is reached by panning: the agent is centred across the canvas and pinned to the top, so the main card is always in view (`useAgentFit`).
  - Card titles are `text-title` (16 px), subtitles are 13 px, and tiles are 40 px. Cards are 236 px wide.
  - A row holds what the canvas width allows at 90 %, two or three cards (`cardsPerRow`, unit-tested).
  - Lower rows take their line from the side that faces the trunk, so no line runs through a card. The anchor dots are no longer drawn.
  - The minimap moved to the top end corner, beside the main card, where no card sits when the graph opens. Under 640 px of canvas it hides.
- **Dock under the canvas only.** The inspector now runs the full height, and Capabilities shows at 1440 without scrolling. The trace column is 272 px. Under 560 px of dock it hides, and the trace stays one tab away.
- **Empty chat.**
  - A centred block: "Talk to your agent", one short line ("Ask what your customers would ask. Test chats are never billed."), and the starters right under it.
  - Under 420 px the short line drops, so the block never touches the tabs.

### After

| # | Check | Result | Evidence |
|---|---|---|---|
| 14 | Empty space and cramping | pass | `agent-build` default-light-1440 opens at 100 % and every card shows whole. At 1280 it opens at 90 % with the first two rows in view, and the rest pans |
| 7 | Truncation and overlap | pass | At 1440, Capabilities with its three rows sits above the fold of the full-height inspector. The minimap covers no card in any Build shot |
| 17 | States | pass | The empty chat is centred with its starters at 1280 and 1440, LTR and RTL |
| 15 | RTL | pass | `agent-build-run` rtl-dark-1280 and `agent-build` rtl-light-1440: the inspector is on the left at full height and the dock is under the canvas. The canvas keeps its own left-to-right frame (React Flow), so the strip and the minimap stay opposite each other |
