# Design review — p23-4 platform-managed models (ADR-088)

Screens: `settings-models` (default, focus, empty, loading, error, rtl × light/dark × 1280/1440) and `agent-create-models-down` (default × light/dark × 1280/1440).
Shots were taken with a private copy of the Playwright config on port 4193, so a server that another session left running on 4173 could not answer for this build.

What changed: Settings → Models no longer has provider keys. It shows the defaults first, then a table of chat models with what each plan includes. Create no longer says "Add a model key first". When the platform cannot serve a model, it says so and offers Try again.

## Pass 1

| # | Check | Result | Evidence |
|---|---|---|---|
| 1 | Accent only for selection, focus, primary action, active tab | pass | Turquoise is on the active Models tab, the active sidebar row and the single "Save defaults" button. The table uses none. |
| 2 | No gradient, glow, blur as decoration | pass | The table and badges are flat. The Create screen's existing backdrop is ADR-082's allowed glass and was not changed. |
| 3 | Status colours only where there is a status | pass | Success, warning and neutral badges appear only in the Status column, for included, not available and needs a plan. |
| 4 | Dark theme keeps the hierarchy | pass | In `default-dark-1440`, headings, secondary copy and the badge tones keep the same order of weight as in light. |
| 5 | Three weights, defined sizes, no all-caps | pass | Headings use the title size and table headers the small size. Model ids are in the code font, as elsewhere. |
| 6 | Sentence case | pass | "Included on", "Not available right now", "Needs the Agency plan", "Save defaults". |
| 7 | Nothing truncated or overlapping | pass | The longest badge, "Not available right now", fits its cell at 1280. The description wraps cleanly. |
| 8 | Radii follow the hierarchy | pass | The table uses the shared `Table` (14) and the selects the shared control (8). |
| 9 | Shadows only on floating things | pass | The table has a border and no shadow. |
| 10 | 4 px grid, similar things spaced alike | pass | The sections use the same `Section` gap as before. Table rows match every other settings table. |
| 11 | Table over a grid of cards | pass | Models are rows in a table, not cards. |
| 12 | One icon set, no emoji | pass | The only icons are the shared Banner's warning icon and the sidebar's Phosphor set. |
| 13 | Selected thing and primary action clear in a second | pass | The active tab is underlined, and "Save defaults" is the only filled button. |
| 14 | No meaningless empty space, nothing cramped | **fail** | In `empty-light-1280`, the Defaults form shows three "None" pickers and an active "Save defaults" with nothing to choose. |
| 15 | RTL renders correctly | pass | In `rtl-dark-1440`, columns mirror, model ids stay LTR in the code font and badges align to the start. The English copy keeps its full stop on the left, as on every other settings screen (pre-existing, not part of this change). |
| 16 | Names and errors per §3 | pass | The Create banner says what happened ("claude-sonnet-5-5 cannot answer at the moment") and the fix (try again, or contact support). It never asks for a key. |
| 17 | Empty, loading, error, long-content states designed | pass | Loading has five skeleton rows and three skeleton fields. Error has the shared problem banner. Empty has an explanation. |
| 18 | Focus ring visible | pass | `focus-light-1280` shows the ring on the first tabbable element, the workspace switcher. |
| 19 | What would look unconsidered beside Linear | **fail** | The column header "Plans" is vague next to a "Status" column: it reads like the workspace's own plan. |

## Fixes

- 14: Defaults is hidden when there are no models. The empty state now shows only the Models section and its explanation.
- 19: Renamed the column to "Included on".

## Pass 2

All 19 checks pass on the re-shot images (`empty-dark-1440` shows only the explanation; the table header reads "Included on"). For check 19, the element that would still stand out beside Linear is the model ids: they are raw registry ids, not product names. That needs display names in the registry, which is noted as a follow-up and not changed here.

## Motion

`motion-models.spec.ts` recorded the provider key dialog, which no longer exists, so it is removed with the dialog. The screen has no new animated interaction: the pickers are native selects and the table has no transitions.

## Pass 3 (after merging main with the simplified Studio, #242)

Main's new labelled sidebar (ADR-086) changed every shot of these screens. Re-shot `settings-models` and `agent-create-models-down` on top of it. `default-light-1440` and `rtl-light-1280` keep the same layout; in RTL the sidebar mirrors to the right and the table columns mirror. All 19 checks still pass. The `agent-build*` shots pass unchanged against main's baselines after the Inspector change, because the mock's models are all available and in plan, so the select shows no reason.

## Pass 4 (after merging main with the RTL punctuation fix and the knowledge layer)

Only the `rtl` shots changed. Main's RTL fix now keeps the full stop at the end of English sentences in RTL (`rtl-light-1280`), so the pre-existing note under check 15 no longer applies. The other 24 shots of the two screens match their baselines. The migration is renumbered to 0033, after the knowledge layer's 0029–0032.
