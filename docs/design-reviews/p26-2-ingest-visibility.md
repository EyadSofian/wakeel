# p26-2 The build shows the knowledge being read, stage by stage

**Screens.** `agent-vibe-building` from `apps/studio/tests/agents-shots.spec.ts`, default and rtl, light and dark, at 1280 and 1440. The fixture is a crawl still walking the site: 42 pages found so far, with live counts for all six stages, one of which has a failure.

**Why.** On 2026-12-12 Eyad uploaded a website and three files, and the build spun for minutes with no detail. Production logs showed three things. The crawl had walked engosoft.com for 3.5 minutes while the source reported 0 pages. The build then wrote the agent after its 4-minute limit, before the site was read. And reading 150 pages took another 4 minutes behind 4 shared slots.

## First pass

| # | Check | Result | Evidence |
|---|---|---|---|
| 7 | Truncation and overlap | fail | The six stage cells wrapped five and one, so "Searchable" sat alone on a second row under "Downloaded" |
| 14 | Empty space and cramping | fail | A spinner sat beside five of the six numbers at once, so the card read as busy rather than as counts |
| 15 | RTL | fail | In rtl, "1 running" read "running 1", and the website pill read "pages found so far · 17 read 42", because the English strings start with a number and took the page's direction |
| 15 | RTL | fail | After `dir="auto"` was added to the whole status line, it aligned left under right-aligned labels |

## Fixes

- **One row (7).** The cells are a six-column grid in pipeline order. The labels are short ("Downloaded", "Extracted", "Cleaned", "Split", "Embedded", "Searchable"), and they fit at 1280.
- **No spinners (14).** Each cell shows the number of documents that passed the stage, then one small line: "n running" in the accent text colour, "n failed" in red, or "Up to date".
- **Direction (15).** The pill detail and the step detail are `dir="auto"`. The status line keeps the page's direction, and its count is a `<bdi>`, so it reads "1 running" and aligns with the label.

## Second pass

| # | Check | Result | Evidence |
|---|---|---|---|
| 1 | Accent use | pass | The accent is on the running step's ring (ADR-082), its "In progress" label, and the "n running" lines. "Write the agent now" is a secondary button |
| 2 | Decoration | pass | No new gradient or glow. The running card keeps ADR-082's processing light |
| 3 | Status colours | pass | Red only on "1 failed" (a real failure count from the api). Green only on the finished step's check |
| 4 | Dark hierarchy | pass | In rtl-dark-1440 the cells sit on `bg-surface` inside the card, with hairline borders and the number in primary text above secondary labels |
| 5 | Weights and sizes | pass | Labels are small, numbers are title semibold, status lines are small. Nothing is all caps |
| 6 | Sentence case | pass | "Write the agent now", "Up to date", "Searchable", "42 pages found so far · 17 read" |
| 7 | Truncation and overlap | pass | All six cells fit in one row at 1280 and 1440, and labels and status lines truncate safely if a translation runs long |
| 8 | Radii | pass | Cells use 10, the write-now panel 14, and the card keeps 18 |
| 9 | Shadows | pass | No shadow added. The cells and the panel are flat with hairlines |
| 10 | Spacing | pass | 4 px grid: 12 px between cells, 16/20 inside them, and 20/24 inside the panel |
| 11 | Card grids | pass | The six cells are a compact strip of stage counters, not repeated content cards |
| 12 | Icons | pass | No new icons. Running uses text, not spinners |
| 13 | Selection and primary action | pass | The running step is the one emphasised card. Writing early is an explicit secondary choice with its consequence stated |
| 14 | Empty space and cramping | pass | The panel's sentence wraps beside the button, and the button never wraps |
| 15 | RTL | pass | rtl-light-1280 and rtl-dark-1440 mirror the strip (Searchable on the left, Downloaded on the right). Counts read "1 running" and "40", and the pill reads "42 pages found so far · 17 read" |
| 16 | Names and errors | pass | The step names say what happens. A failure shows its count in the stage where it happened, and the source's reason stays on the Knowledge screen and the failed-sources banner |
| 17 | States | pass | Before the first count the step says "Finding every page". The settled state goes straight to "Writing your agent", and failures are listed in the existing banner |
| 18 | Focus ring | pass | No new input. The button uses the shared focus ring |
| 19 | Unconsidered element | pass | None left. The last one was the spinner on every cell, which made a healthy pipeline look stuck |
