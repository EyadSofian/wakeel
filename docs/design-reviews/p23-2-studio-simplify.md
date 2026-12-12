# p23-2 Simpler Studio: labelled sidebar, two-zone Build, tools catalogue, build motion (ADR-086)

Eyad, 2026-12-12: the Studio must be simple for someone vibe coding; the sidebar is hard to
understand; the motion is weak. Before: `p23-2/before-build-1440.png` (13-icon rail, outline,
half-size graph, inspector always open). After: `p23-2/after-*.png`.

## First pass

| Check | Result | Evidence |
|---|---|---|
| Graph readable at 1440 | fail | `agent-build/default-light-1440`: with a 0.75 fit floor the specialist card was cut at the start edge and the Add card at the end edge |
| Add component twice | fail | the dashed Add card on the graph and the new toolbar button overlapped at the top end |
| Graph at 1280 | fail | `agent-build/default-light-1280`: cards fitted at about 0.6, main agent text small |

Fixes: the dashed Add card is gone from Build (the toolbar has Add component); columns are 320 px apart instead of 360; fit padding 0.08; fit floor 0.6.

## Second pass

| # | Check | Result | Evidence |
|---|---|---|---|
| 1 | Accent use | pass | accent only on Publish, the active sidebar row's icon, the selected card's ring, the focused compose box and Send |
| 2 | Gradient, glow, blur | pass | none added; the main card's ADR-082 halo and the Dialog's ADR-033 glass are unchanged |
| 3 | Status colours | pass | only Draft/Live badges and the Approval chip |
| 4 | Dark hierarchy | pass | `agent-build/default-dark-1280`: Architect panel, graph and sidebar keep the light theme's order; cards stand off the canvas by their hairline |
| 5 | Weights and sizes | pass | sidebar group labels use the micro size, no caps; Architect title body/semibold |
| 6 | Sentence case | pass | "Set up", "Go live", "Add component", "Wakeelk Architect", "Show the field" |
| 7 | Truncation and overlap | pass | `agent-build-architect/default-light-1440`: change rows clamp to two lines; no overlap between toolbar and cards after the fix |
| 8 | Radii | pass | catalogue cards radius-lg, compose box radius-xl like the old ask bar, drawer square to the edge |
| 9 | Shadows | pass | only the drawer (floats over the graph), the lifted hover card and the dialog have shadows |
| 10 | 4 px grid | pass | all new spacing from `--space-*`; sidebar subgroups share one gap |
| 11 | Identical card grid | pass | the catalogue is a grid on purpose: each card carries a different "Needs" line, which a list row could not show |
| 12 | Icons | pass | Phosphor only; Robot for Agents, X for the drawer close, ArrowUpRight for cards that open another page |
| 13 | Selection and primary action in one second | pass | `agent-build-tool/default-light-1440`: the selected card has the accent ring and the drawer names it; Publish is the only filled button |
| 14 | Empty space / cramped | pass | the Architect's empty space holds the three examples; at 1280×720 the sidebar's last row (Settings) still clears the account row |
| 15 | RTL | pass, with a pre-existing note | `agent-build-tool/rtl-light-1440`: sidebar on the right, Architect next to it, drawer on the left edge sliding from the left. English strings that have no Arabic message yet show their full stop at the start of the line (".you"); the same happens on `settings-members/rtl` on main, so it is not new here |
| 16 | Names and errors | pass | the issues banner says what to fix and opens the drawer with "Show the field" |
| 17 | Empty, loading, error | pass | `agent-build/loading` and `agent-build/error` re-shot; Architect idle state is the empty state |
| 18 | Focus ring | pass | compose box shows the accent ring on focus; catalogue cards lift and ring on keyboard focus |
| 19 | Beside Linear or Figma | pass | second pass: the graph's zoom controls and the toolbar now sit at the same height on opposite corners |

## Motion

`pnpm --filter @wakeel/studio exec playwright test --project=motion tests/motion-build.spec.ts`
(the agent screens are not in `screens.ts`, so `--screen` cannot name them).

| Interaction | Normal | Reduced | Evidence |
|---|---|---|---|
| Build sequence | cards 70 ms apart, 240 ms each, settle curve, 590 ms for the sample agent | 0 ms apart, 80 ms fade | `.motion/agent-build/sequence-normal-timing.json`; frame `p23-2/motion-build-25.png` shows the main card and the first specialist in, `orders` arriving |
| Inspector drawer | 280 ms slide from the end edge, no bounce | 80 ms | `p23-2/motion-drawer-50.png`; Escape closes it |
| Screen entrance | content rises 10 px over 240 ms | no travel | `wk-screen-enter` on every screen's main area |
| Home cards | the same sequence as Build | none | `wk-build-in` with the card's place |
| Catalogue cards | the same sequence, at most six steps | none | Add component dialog |
| Hover and press | lift `--lift`, press `--press-scale` | lift 0, scale 1 | ADR-033 tokens |
