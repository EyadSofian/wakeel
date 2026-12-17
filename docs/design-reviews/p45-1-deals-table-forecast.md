# Design review: the Deals table, the weighted forecast, the notch and the deal card (ADR-119 §4)

**Screens:** `deals`, `deals-table`, `deal-sheet`, `inbox`, `inbox-thread`. Light and dark, at 1280 and 1440, in English and in Arabic.

**Shots:** `apps/studio/tests/__baselines__/`, taken on port 4199.

## What Eyad asked for and what changed

| Ask or finding | Action |
|---|---|
| "Continue with the table view and the forecast." | A Board / Table switch for open deals. The person's choice is kept in this browser. "No next step", Won and Lost are always a table. The table is full width with a sticky header and sortable columns: Deal, Contact, Stage (with its probability), Value, Weighted, Next step, Owner, Expected close. It ends with an "All open deals" row that shows the open and weighted value per currency, computed from the database totals rather than the loaded page. |
| Forecast logic. | `forecast.ts` takes each stage's configured probability. A stage without one gets its share of the way through the open stages, short of certainty (of five stages: 17, 33, 50, 67, 83 %). The first draft gave the last stage 100 %, which read wrongly in the shots. Money is never added across currencies, and currencies keep a fixed order when sorting. |
| "The selected tab's notch should flow out of the sidebar; on dark Deals it looks cut off." | The notch is drawn in `--bg-canvas`, but the Deals page and the Inbox views pane used `--bg-surface` and `--bg-subtle`. Both now sit on `--bg-canvas`, so the selected row runs into the page without a seam. |
| "The prices beside the title are not nice." | Removed. The forecast lives in the table's totals row, and each stage's value and probability are in its column header. |
| "The cards are not organised well; research it." | Checked against the Pipedrive, HubSpot and Attio docs: a few fields, the name first, then who the deal is for, and the value and owner at the foot. The card now reads, in order: the title (two lines at most), the contact with a person icon, the next step or "Needs a next step", then a foot with the value (or "No value yet"), the days in stage and the owner's avatar. |
| The table cut off its last column at 1440. | The owner shows as an avatar, with the name in the tooltip and for screen readers. Cells stop at `--size-grid-cell`. "In stage" was dropped from the table, because the board card shows it. |
| Found on the way: the deals search was never sent to the API. | `useDeals` sends `search`. |

## Tests

- `forecast.test.ts`: 9 tests covering probability, weighted totals, one deal's weighted value, and sorting (currencies, Arabic collation, missing values last).
- `deals-board.spec.ts` (flows): 4 tests.
  - moving a deal with the keyboard;
  - a drag that the stage requirements refuse;
  - the table sorting, with the layout choice kept across a reload;
  - the totals row.

## Not reviewed

- Sorting covers the deals already loaded (up to 100 per page). The table says so whenever more exist. Sorting on the server needs a cursor per sort key; that is a follow-up.
- The narrow layout (below 960 px) was not shot.
- No motion review was done.
