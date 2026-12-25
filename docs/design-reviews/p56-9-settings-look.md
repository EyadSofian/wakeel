# Design review: settings in shades and line (p56-9, ADR-143)

General, Members, Billing, Integrations, Models, API keys, Audit log and the phone's "More" panel. Pictures taken at 390, 820, 1024, 1280 and 1440 px, in English and Arabic, light and dark; contact sheets of every page opened and looked at.

## Pass 1: coloured icon tiles and tinted number cards

| # | Check | Result | Evidence |
|---|---|---|---|
| 1 | Accent use | **fail** | Every block carried its own colour; Eyad: "the colours look like AI" |
| 2 | Gradient, glow, decoration | **fail** | Pastel cards were decoration: the colour said nothing |
| 3 | Status colours | **fail** | Role chips used status colours for things that are not a state |
| 4 | Dark hierarchy | pass | Frame, panel and strip are three shades in dark too |
| 5 | Weights and sizes | pass | ADR-142's roles |
| 6 | Sentence case | pass | Copy read in both languages |
| 7 | Clipped or overlapping | **fail** | "Remove" lay on the table's edge at 1280; "Studio and De" cut in its box; square corners showed over the panel's round ones |
| 8 | Radii | **fail** | As above |
| 9 | Shadows | pass | Only the bottom panel floats |
| 10 | Spacing | pass | Token spacing |
| 11 | Card grid | pass | Cards in one row share a height |
| 12 | Icons | **fail** | Icons in coloured tiles, and still when touched |
| 13 | Selected and primary | **fail** | "More" on a phone marked two pages as open |
| 14 | Empty or cramped | **fail** | "Claude Sonnet 5.5" broke in two beside its "Default" chip; six integration cards took six phone screens |
| 15 | RTL | pass | Names isolated; Latin ids stay left to right |
| 16 | Names and errors | pass | An integration that is not built says "Soon" and has no button |
| 17 | States | pass | Loading, empty, error and no-permission kept on every page |
| 18 | Focus ring | pass | Unchanged |
| 19 | Least considered element | **fail** | The page title broke into single letters at 820 |

## Pass 2

All 19 pass on the retaken pictures. Colour is left on states, the main action and logos. Icon motion is checked by `tests/icon-motion.spec.ts`: it draws under the pointer, lands on opening, and is still with reduced motion.

## Known and left

- Looked at in a desktop browser at these sizes, not on a real phone.
- 64 of the listed integrations are not built. They are marked and cannot be clicked.
- The home page and the Desk keep coloured number cards.
- `tests/perf.spec.ts` still fails here and on `main` (see p56-6).

| Metric | Score /10 | Evidence |
|---|---:|---|
| Enterprise Quality | 9 | One frame for seven pages, with every state |
| Best Practices | 9 | Native controls, named regions, reduced motion respected |
| Performance | 9 | First load 196.9 of 197 KB with no budget raised; the settings styles and logos load only when needed |
| Security | 9 | No API, data or permission change; logos are our own files, fetched from no one else |
| DRY | 9 | `SetCard`, `Tally`, `CopyBox` and `Logo` serve every page; unused texts removed |
| Clean Code | 9 | The catalogue is data with a test that each entry has a logo and both languages |
| UX | 9 | Search and one filter over all integrations; models read by name, not by id |
