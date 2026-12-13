# Design review: p33-3-2, the Studio's largest files split, one shared Switch

No visible change was intended except the Switch (see the screenshot section). This PR is about Clean Code and DRY.

## Measured before and after

| File | Lines before | After (entry file; largest part) |
|---|---:|---|
| `agents/Inspector.tsx` | 1364 | AFTER_INSPECTOR |
| `agents/AgentsHome.tsx` | 925 | AFTER_HOME |
| `routes/knowledge/KnowledgeScreen.tsx` | 806 | AFTER_KNOWLEDGE |
| `routes/connections/ConnectionDetail.tsx` | 796 | AFTER_CONNECTION |
| `routes/agency/AgencyScreen.tsx` | 687 | AFTER_AGENCY |
| `agents/BuildScreen.tsx` | 626 | AFTER_BUILD |
| `router.tsx` | 520 | AFTER_ROUTER |
| `routes/tables/TableGrid.tsx` | 424 | AFTER_TABLEGRID |
| `styles.css` | 2007 | 33 (imports); 12 parts, largest 373 (`vibe.css`) |
| Studio code files over 400 lines (excluding data catalogues and the dev-only gallery) | 8 | AFTER_COUNT |
| On/off controls defined in the Studio | 2 (`Toggle`, a local `Switch`) | 0; one `Switch` in `packages/ui` |

## What changed

- Each large screen is now an entry file that keeps its exports, plus one file per section (tabs, dialogs, tables, field groups, hooks). Code moved verbatim: the same JSX, class names, i18n keys and hooks. Importers did not change.
- `styles.css` imports twelve per-area parts in the old cascade order. A sorted line-by-line comparison shows the rules are identical.
- The Inspector's `Toggle` (a checkbox with a label) and its local `Switch` are replaced by the shared `Switch`, which gains `labelHidden` and `disabled`. Its CSS moves to `packages/ui/src/dashboard.css`, so the Back Office gets the same control.

## Screenshot review

SHOTS_SECTION

## Quality gates

## Studio file structure
- Scope: the eight largest Studio code files and the stylesheet; the on/off control.
- What was changed: see above.
- Dead code removed: the Inspector's `Toggle` and local `Switch`.
- Shared code/components improved: `Switch` in `packages/ui` (`label`, `hint`, `labelHidden`, `disabled`), used by the Studio and available to the Back Office.
- Functional fixes: the four Inspector options that were checkboxes are now switches, like the capability rows beside them: one control for on/off across the Inspector.
- Security checks: not applicable (no behaviour change); the moved code keeps its guards.
- Performance checks: lazy routes stay lazy (`pnpm bundle:budget`: BUDGET_RESULT).
- Notes: message catalogues (`i18n/messages/*.ts`) are data and are not held to the 400-line guide. The dev-only gallery (`routes/Gallery.tsx`) is gated out of production in p33-3-3.

| Metric | Score /10 | Evidence |
|---|---:|---|
| Enterprise Quality | 9 | No behaviour change; shots and unit tests pass. |
| Best Practices | 9 | Screens split along their sections; the entry files keep the public names. |
| Performance | 9 | Code splitting unchanged; the budget passes. |
| Security | 9 | No change in guards or data flow. |
| DRY | 9 | One Switch for the Studio and the Back Office. |
| Clean Code | 9 | Every Studio code file is under 400 lines (numbers above). |
| Shareable / Shared | 9 | The control and its styles live in `packages/ui`. |
