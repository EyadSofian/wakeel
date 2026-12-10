# Design review — p18-5 Studio v2 agent screens (ADR-079)

Screens: agents home, Create, Build (agent selected, HTTP tool selected), Test (empty, after one turn), Runs (list with a run open, empty). Shots: `apps/studio/.shots/{agents-home,agent-create,agent-build,agent-build-tool,agent-test,agent-test-empty,agent-runs}/`, light and dark, 1440 and 1280, from `tests/agents-shots.spec.ts` with Arabic and mixed-direction data.

## Pass 1 (fails found and fixed)

- Build: graph edges left from the bottom handle and looped around nodes to reach knowledge on the left and tools on the right. Fixed: each edge leaves and enters by the side facing the other node.
- Top bar: the "Draft" state mark (built for the dashboard table) overlapped the Publish button. Fixed: a `Badge`.
- Build inspector: method select read "POS", the input type select read "1", "Required" was clipped. Fixed: inputs and headers are stacked rows inside a bordered group; method and address on their own lines.
- Create: the description box showed one line, because the shared Textarea sizes to its content. Fixed with `field-sizing-fixed` at seven rows.
- Test: the reply never appeared in the shot. Cause was the mock's Bridge envelope (wrong id prefix, no `apiVersion`), not the screen. Fixed in the mock; the screen renders the streamed reply, the footer, the lit graph and the timeline.

## Pass 2 checklist

1. Pass, with an extension — accent marks the selected node, the primary action and the active rail item; category colours now also mark timeline rows and the approval card, with the same meaning as on the graph (AI, tool, knowledge, person). Recorded in ADR-079 §3.
2. Pass — no gradient, glow or blur; edges and nodes are flat token colours.
3. Pass — green, amber and red appear only on run status badges and failed rows.
4. Pass — dark Build and Runs keep the same order of emphasis: surfaces, node borders, accent on the selected node only.
5. Pass — node kind labels are sentence case at the micro size, no capitals or tracking.
6. Pass — every label and button is sentence case ("Ask for a change", "Apply change", "New chat").
7. Pass after pass 1 — the step detail line in the timeline ends with an ellipsis by design ("7040 in (520…"); nothing overlaps.
8. Pass — controls `rounded-sm`, nodes and the runs table `rounded-md`, chips `rounded-full`.
9. Pass — only the Add menu (a popover) has `shadow-pop`.
10. Pass — spacing uses the token grid; inspector sections share one padding.
11. Pass — runs are a table, the timeline a list; no card grid.
12. Pass — graph and inspector icons are Lucide at one stroke; rail icons are the Wakeelk set (play and pulse added in the same style).
13. Pass — the selected node has the accent border and the inspector names it; Publish is the only filled button in the top bar.
14. Fail (open) — at 1280 × 720 the graph is drawn at about 75% with unused space above and below it. Fit is capped so text stays readable on small agents; a better layout for wide graphs is the next step.
15. Pass — Arabic names, instructions, starters and replies render right-to-left with `dir="auto"` inside the English chrome; Latin course names inside Arabic sentences keep their order.
16. Pass — names follow the agent vocabulary (agent, specialist, tool, knowledge); errors show title and fix (save failures, Create failures name the step and what was already created).
17. Pass for home, Build and Runs (empty, loading, error shot); Test's loading state is the typing indicator, not shot separately.
18. Fail (not covered) — this spec has no focus state yet; the shared controls keep the focus ring from the design system, but it is not shown in these shots.
19. Pass 2 — the element that looks least considered is the graph's fit at 1280 (see 14).
