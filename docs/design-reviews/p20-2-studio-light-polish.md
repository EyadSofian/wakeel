# Design review — p20-2 light by default and the sidebar (ADR-084)

Screens: every `shots` screen (293) and the knowledge and tables flows (6), re-shot with `--update-snapshots=all`. Looked at: agents-home light 1440, settings-members light 1440, settings-models rtl light 1440, agent-build light 1440, agents-home dark 1440.

## Pass 1 (what was wrong)

1. Dark shots came out light once the boot script pinned light: the harness only emulated the system theme. It now pins the theme it shoots, the way a person's choice does.
2. Arabic workspace and person names in the sidebar cards aligned right while the line under them aligned left. Names are isolated with `bdi dir="auto"` in a left-aligned line.
3. The settings top bar repeated the workspace switcher already at the top of the sidebar; it now reads "Settings".

## Pass 2 checklist

| # | Result | Evidence |
|---|---|---|
| 1 | pass | Turquoise only on primary actions and the active row's icon. |
| 2 | pass | No glow, blur or gradient added; the active row is a raised white row, not a lit one. |
| 3 | pass | Status colours unchanged. |
| 4 | pass | Dark shots render dark when pinned; the sidebar uses the dark `--bg-subtle` step there. |
| 5 | pass | Labels 12 px medium, rows 14 px medium, names semibold; no all-caps. |
| 6 | pass | "Workspace", "Settings". |
| 7 | pass | Long Arabic workspace names truncate inside the card. |
| 8 | pass | Rows 8, cards 10. |
| 9 | pass | Shadow only on the active row (`--shadow-node`) and menus. |
| 10 | pass | Rows 36 px, groups 16 px apart, card and nav share the 12 px inset. |
| 11 | pass | The sidebar shows the workspace, the open agent and the pages, nothing decorative. |
| 12 | pass | Phosphor regular for rows, duotone for the active one. |
| 13 | pass | One active row, white and raised. |
| 14 | pass | Collapsed rows are 40 px squares. |
| 15 | pass | Names render with `dir="auto"` through `bdi`. |
| 16 | pass | No new failure paths. |
| 17 | pass | Empty, loading and error states unchanged and re-shot. |
| 18 | pass | Rows keep the focus ring; cards are buttons. |
| 19 | fail → noted | The settings page still shows its own tabs beside the sidebar's workspace pages; merging the two is a larger navigation change. |
