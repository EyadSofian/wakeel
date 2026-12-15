# Design review — p18-7 professional Studio (ADR-080)

Screens: agents-home, agent-create, agent-create-no-keys, agent-build, agent-build-tool, agent-test, agent-test-empty, agent-runs, plus every older screen re-shot under the new shell (289 shots, light and dark, 1440 and 1280, RTL where the screen has it).

## Pass 1 (what was wrong)

1. A liquid-glass restyle was tried first and rejected by Eyad as machine-made; it was parked on a local branch and not shipped.
2. Home: the activity panel fell under the cards at 1440, because Tailwind's breakpoints are cleared by the token theme (`xl:` produced nothing). Fixed with a grid that adds the activity column from 1200 px.
3. Build: sidebar 248 + outline 272 + inspector 520 left the graph a strip. Fixed: the sidebar starts collapsed on agent pages and the inspector went back to 360 px.
4. Test: the graph was sometimes empty in the shot. Cause: a new `Set` on every render rebuilt the nodes, and React Flow hides nodes until it has measured them. Fixed in `AgentGraph` by keying on the sets' contents; the shot now waits for the stored run and visible nodes (6 of 6 runs stable).
5. Test, Runs and New agent showed only the agent's name or a workspace select in the top bar. They now show the breadcrumb.
6. Connections, Knowledge and Tables shots showed "We could not find that": the shared mock did not serve the agent draft those pages load since ADR-079. The mock now serves it.

## Pass 2 checklist

| # | Result | Evidence |
|---|---|---|
| 1 | pass | Turquoise only on New agent, Publish, the active outline row, the selected node, the workspace tile and the messages sparkline; category colours only on graph nodes, outline-adjacent tiles and agent avatars. |
| 2 | pass | No gradients, glows or blur; sparkline areas are a flat 12 % fill. |
| 3 | pass | Green only on Live and Completed, red only on errors and the errors sparkline, the approval pill only on tools that ask a person. |
| 4 | pass | Dark uses its own neutral steps (surface #121214 on canvas #0b0b0c, borders #202024), not an inversion; hierarchy matches light in agents-home and agent-build. |
| 5 | pass | Regular, medium and semibold only; sizes from the scale; no all-caps or tracked labels. |
| 6 | pass | "New agent", "Recent activity", "Last edited", "Ask AI to change the agent". |
| 7 | pass | Long Arabic names and summaries truncate at word ends with an ellipsis in cards and outline rows; nothing overlaps at 1280. |
| 8 | pass | Controls 8–10, cards and nodes 14–18, menus 10. |
| 9 | pass | Shadows only on menus, the Ask AI bar, zoom controls, and cards or nodes under the pointer. |
| 10 | pass | Gaps from the 4 px scale; cards share one padding (24) and one gap (20). |
| 11 | pass | The card grid is the agents' overview with different live numbers per card; the list view is one click away for density. |
| 12 | pass | Phosphor throughout the new shell, home and Build (regular, fill for active, duotone for parts); older screens still use Lucide inside their content, noted below. |
| 13 | pass | The active page has a filled icon and a muted fill; the selected node has the accent ring; one primary button per screen. |
| 14 | pass | Build's graph now has the middle of the screen; no hit target under 28 px. |
| 15 | pass | Arabic agent names, summaries and instructions render right-to-left with `dir="auto"` in cards, outline, nodes and inspector. |
| 16 | pass | The no-keys banner says what is missing and links to model settings; activity errors say to reload. |
| 17 | pass | agents-home has empty, loading and error shots; the activity panel has its own loading, empty, error and no-permission text. |
| 18 | pass | gallery and sign-in focus shots show the ring on the first control (the shot now waits for the page's first control before Tab). |
| 19 | fail → noted | Next to Linear, the graph nodes are still small at 1280 with the inspector open, and Knowledge, Tables and Connections still use the older inside-page layout with Lucide icons. Both are the next pass. |
