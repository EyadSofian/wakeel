# Design review: text keeps a readable line (p56-8, ADR-142)

Every page of Studio and Desk measured at 360, 390, 600, 768, 820, 1024, 1280 and 1440 px in English and Arabic. Opened and looked at: 16 pages at 820 and at 1280 in both languages, and the 22 phone pages in English light and Arabic dark. Four Back Office pages before and after.

## Pass 1

| # | Check | Result | Evidence |
|---|---|---|---|
| 1 | Accent use | pass | Unchanged |
| 2 | Gradient, glow, decoration | pass | None added |
| 3 | Status colours | pass | Unchanged |
| 4 | Dark hierarchy | pass | Facts use the secondary colour, which passes contrast in both themes |
| 5 | Weights and sizes | **fail** | In rows the name and its facts had one weight and one colour; conversation names were lighter than contact names |
| 6 | Sentence case | pass | No copy changed |
| 7 | Clipped or overlapping | **fail** | "Agent setti…"; the agent's name in the top bar as one letter at 820; the customer's name as one letter at 1280 |
| 8 | Radii | pass | Unchanged |
| 9 | Shadows | pass | Unchanged |
| 10 | Spacing | **fail** | At 768 to 1100 px the open column left the inbox's number cards 18 px of text |
| 11 | Card grid | **fail** | Four number cards broke into three and one; plans two words to a line |
| 12 | Icons | pass | Unchanged |
| 13 | Selected and primary | pass | Unchanged |
| 14 | Empty or cramped | **fail** | "No next step" in three lines; stage chips in three rows per stage |
| 15 | RTL | **fail** | An Arabic name in an English page sat at the far side, away from its icon |
| 16 | Names and errors | pass | Titles are never cut now |
| 17 | States | pass | Unchanged |
| 18 | Focus ring | pass | Unchanged |
| 19 | Least considered element | **fail** | "Studio / Agents /" took the bar and left the name no room; the trail broke in two lines on a phone |

Fixes are the decisions of ADR-142.

## Pass 2

All 19 pass on the retaken pictures. Stacked or cut texts went from 57 to a dozen, all read and left on purpose: a second line of a row that ends in an ellipsis, a long web address inside a message, a hint in the Build panel at 177 px, two card captions of three short lines at 600 to 768 px.

## Known and left

- Measured in a desktop browser at these sizes, not on a real phone.
- Pipelines, members and secrets scroll sideways in a narrow window.
- `tests/perf.spec.ts` still fails here and on `main` (see p56-6).
- The committed desktop pictures of other pages, Studio and Back Office, still show the old weights.

| Metric | Score /10 | Evidence |
|---|---:|---|
| Enterprise Quality | 9 | One rule for width and one for weight on every page of the product |
| Best Practices | 9 | Boxes wrap by their own width; text sizes and zoom untouched |
| Performance | 9 | First load 196.9 of 197 KB; CSS went down to 49.7 of 50 |
| Security | 9 | No API, data or permission change |
| DRY | 9 | Rules sit in the shared header, table and card styles; 48 unused tokens removed |
| Clean Code | 9 | No per-page exceptions; a test measures the rule |
| UX | 9 | Names lead, facts step back, actions stay whole |
