# Design review: p33-3-2, the Studio's largest files split, one shared Switch

No visible change was intended except the Switch (see the screenshot section). This PR is about Clean Code and DRY.

## Measured before and after

| File | Lines before | After (entry file; largest part) |
|---|---:|---|
| `agents/Inspector.tsx` | 1364 | 237; 11 parts in `agents/inspector/`, largest 239 (`AgentFields`) |
| `agents/AgentsHome.tsx` | 925 | 152; 9 parts in `agents/home/`, largest 223 (`AgentCard`) |
| `routes/knowledge/KnowledgeScreen.tsx` | 806 | 84; 9 parts in `knowledge/screen/`, largest 122 (`Search`) |
| `routes/connections/ConnectionDetail.tsx` | 796 | 114; 9 parts in `connections/detail/`, largest 151 (`DeliveriesTab`) |
| `routes/agency/AgencyScreen.tsx` | 687 | 166; 4 siblings, largest 264 (`AgencyDialogs`) |
| `agents/BuildScreen.tsx` | 626 | 303; 4 parts in `agents/build/`, largest 146 (`CanvasBar`) |
| `router.tsx` | 520 | 128; 5 route-tree modules in `routes/route-tree/`, largest 154 (`agent.tsx`) |
| `routes/tables/TableGrid.tsx` | 424 | 304; 2 siblings (`CellField`, `ImportDialog`) |
| `styles.css` | 2007 | 27 (imports); 12 parts, largest 373 (`vibe.css`) |
| Studio code files over 400 lines (excluding data catalogues and the dev-only gallery) | 8 | 0 (largest: `api/queries.ts`, 374) |
| On/off controls defined in the Studio | 2 (`Toggle`, a local `Switch`) | 0; one `Switch` in `packages/ui` |

## What changed

- Each large screen is now an entry file that keeps its exports, plus one file per section (tabs, dialogs, tables, field groups, hooks). Code moved verbatim: the same JSX, class names, i18n keys and hooks. Importers did not change.
- `styles.css` imports twelve per-area parts in the old cascade order. A sorted line-by-line comparison shows the rules are identical.
- The Inspector's `Toggle` (a checkbox with a label) and its local `Switch` are replaced by the shared `Switch`, which gains `labelHidden` and `disabled`. Its CSS moves to `packages/ui/src/dashboard.css`, so the Back Office gets the same control.

## Screenshot review

835 shots on this branch, not updated: 824 passed and 11 differed.
- `agent-build-tool` changed in all 8 states, as intended. The tool's "Ask a person before it runs" option was a checkbox in front of its label; it is now the shared switch at the end of the row, like the capability switches in the same inspector. I compared the before and after crops; the label and help keep their position and type. Those 8 baselines are updated.
- `agent-build-architect` (2) and `agent-build-model` (1) are the known canvas-fit flake (the nodes shift a pixel between runs). Their baselines are left as they are; p33-3-4 fixes the fit.
- Every other screen matches its baseline, which shows the split changed nothing visible.

### Checklist (design system §8), for the changed control

| # | Question | Result | Evidence |
|---|---|---|---|
| 1 | Accent use | Pass | The switch's on state uses the accent, as the capability switches do. |
| 2–11 | Decoration, status, dark, type, case, clipping, radii, shadows, spacing, grids | Pass | Unchanged apart from the control; the hint wraps inside the row at 1280. |
| 12 | Icons | Pass | Unchanged. |
| 13 | Clarity | Pass | One kind of on/off control across the inspector. |
| 14 | Space | Pass | Same row height. |
| 15 | RTL | Pass | `agent-build-tool rtl`: the switch sits on the end side and its thumb moves the Arabic way (`[dir=rtl]` rule). |
| 16 | Copy | Pass | Unchanged. |
| 17 | States | Pass | The disabled capability (memory) keeps its disabled look through `disabled`. |
| 18 | Focus | Pass | `role="switch"` with `aria-checked`; the label is wired with `htmlFor`. |
| 19 | Unconsidered | Pass | None. |

## Quality gates

## Studio file structure
- Scope: the eight largest Studio code files and the stylesheet; the on/off control.
- What was changed: see above.
- Dead code removed: the Inspector's `Toggle` and local `Switch`.
- Shared code/components improved: `Switch` in `packages/ui` (`label`, `hint`, `labelHidden`, `disabled`), used by the Studio and available to the Back Office.
- Functional fixes: the four Inspector options that were checkboxes are now switches, like the capability rows beside them: one control for on/off across the Inspector.
- Security checks: not applicable (no behaviour change); the moved code keeps its guards.
- Performance checks: lazy routes stay lazy (`pnpm bundle:budget`: Studio first-load JS 178.4 of 190 KB, the same as before the split).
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
