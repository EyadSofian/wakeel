# Design review: p31-4, tighter measurements (ADR-097)

**Request:** Eyad, 2026-12-13, item 4: re-check sizes and spacing across the pages (cards, headers, column widths, tables) on the 4 px grid. "The measurements all need tightening again."

**Shots:** Studio 575 of 575 and Back Office 112 of 112, with every baseline refreshed.

**Images:**
- `p31-4/pages.png`: the Back Office at 1280 and the Studio home at 1440;
- `p31-4/column-24.png`: the column with a 24 px guide;
- `p31-4/stats-1280.png`: the five stat cards at 1280.

## Pass 1

| # | Check | Result | Evidence |
|---|---|---|---|
| 7 | Truncation | fail | With the narrower stat minimum, "Confirmed addresses" ended in an ellipsis at 1280. Stat captions now wrap to a second line, with a clamp at two (`stats-1280.png`). |

## Pass 2

| # | Check | Result | Evidence |
|---|---|---|---|
| 5 | Weights and sizes | pass | Every spacing value is a token, and the half steps (2 and 6 px) remain only inside one control or between the lines of one text block. |
| 10 | Grid | pass | The column has one start line at 24 px: mark, workspace tile, row icons and group labels (`column-24.png`, red guide). |
| 11 | Card grid vs list | pass | Every card has a 20 px inside, and flush tables start 20 px in, the same as the card's title. |
| 14 | Empty space | pass | One 20 px rhythm between sections and between cards. The page's bottom padding (40) now matches its sides. |
| 17 | States | pass | At 1280 the Back Office's five stat cards sit in one row, not 4 + 1 (`pages.png`, left). |
| 19 | Weakest element | pass | The chart cards' headers keep their 40 px minimum height, so a title with actions and one without line up. |

## Seven gates

| Gate | Score | Evidence |
|---|---|---|
| Enterprise quality | 9 | 687 of 687 shots, all baselines refreshed. |
| Best practices | 9 | One rhythm and one start line, written down in ADR-097, so the next screen has a rule to follow. |
| Performance | 9 | CSS values only. |
| Security | 9 | No behaviour changes. |
| DRY | 9 | Every card's inside comes from one token (`--space-7`), not per-card numbers. |
| Clean code | 9 | Seventeen spacing declarations changed, each traced to a row of ADR-097's table. |
| Shared components and design | 9 | The spacing scale is unchanged; one size token changed, by ADR. |
