# Design review — p18-14 agent appearance, sidebar, chat and graph (ADR-083)

Screens: every `shots` screen re-shot with the new sidebar (293, light and dark, 1440 and 1280, RTL), plus the knowledge and tables flows (6). Looked at: agents-home, agent-build (light and dark), agent-test, settings-models, knowledge-sources.

## Pass 1 (what was wrong)

1. `--update-snapshots` kept the old baselines because the new icons and the tinted active row fall under the 0.1 % pixel threshold; the first look at agents-home still showed robots. Re-shot with `--update-snapshots=all` and checked again.
2. The outline row and the inspector header still showed the robot after the graph took the chosen icon. `partIcon` now reads the appearance, and the header tile uses the chosen colour.
3. The colour swatch named "Amber" renders orange in both themes; renamed "Orange".
4. A glow on the active nav marker would light an idle surface (ADR-082 forbids it); the marker is a flat 2 px bar.
5. The answering tile first used `wk-breathe`, which fades it to 35 %; it now uses the travelling border and glow, like the build card.

## Pass 2 checklist

| # | Result | Evidence |
|---|---|---|
| 1 | pass | Turquoise stays on primary actions, the active nav row and marker, the selected node; agent faces use the six category colours. |
| 2 | pass | Light only on what works now: the answering tile and the working graph node; the main node's halo is static (ADR-082 halo). |
| 3 | pass | Status colours unchanged (Live, errors, approval). |
| 4 | pass | Dark theme uses the same category tokens, which pass the contrast check in both themes. |
| 5 | pass | No new type sizes; picker legends are small medium. |
| 6 | pass | "Icon", "Colour", "Shown on the home page, in the sidebar, on the graph and in chats." |
| 7 | pass | Long Arabic agent names truncate in the sidebar card and home cards. |
| 8 | pass | Tiles 8–10, swatches full. |
| 9 | pass | No new shadows. |
| 10 | pass | Icon grid on the 2 px gap; sidebar card shares the nav's inline padding. |
| 11 | pass | Each agent now differs at a glance (agents-home: graduation cap blue, briefcase rose). |
| 12 | pass | Phosphor duotone for faces and the active nav icon. |
| 13 | pass | One active nav row, one selected icon and swatch. |
| 14 | pass | Icon choices are square cells ≥ 36 px at 360 px inspector width; swatches 36 px. |
| 15 | pass | Agent names render with `dir="auto"` in the sidebar card. |
| 16 | pass | No new failure paths; the picker cannot produce an invalid value (radio groups over the contract's enums). |
| 17 | pass | Agents without an appearance keep the robot and the id colour (HR assistant in the list view before this change, every older fixture). |
| 18 | pass | Both picker groups are native radios; focus shows the accent ring on the cell. |
| 19 | fail → noted | The graph's nodes are still small at 1280 with the inspector open; the layout is tighter (columns 1.2 instead of 1.4) but a proper zoom-to-readable pass is still to do. |
