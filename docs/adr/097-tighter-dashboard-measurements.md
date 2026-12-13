# ADR-097: Tighter dashboard measurements

**Status:** accepted (2026-12-13). Eyad wrote "Yes, approve and deploy".
**Owner input:** Eyad, 2026-12-13: re-check sizes and spacing across the pages (cards, headers, column widths, tables) for consistency on the 4 px grid. "The measurements all need tightening again."
**Changes:** one token value (`--size-widget-min`), and which spacing tokens the ADR-092 frame and widgets use. The spacing scale itself is unchanged.

## What was off

| Where | Before | Problem |
|---|---|---|
| Column | brand mark at 20 px, row icons at 24 px, workspace card's tile at 19 px | three different start lines in one column |
| Column | the cards' padding was 6 px, and rows in a group were 2 px apart | off the 4 px grid between separate things |
| Page | sections 24 px apart, cards in a grid 20 px apart | two rhythms on one page |
| Cards | 24 px inside a stat card, 20/24 in a card header, 24 px at a flush table's edge | a stat card and a chart card beside it had different insides |
| Widgets | 6 px gaps in breadcrumbs, card actions, plan card, chips, progress rows | off the grid |
| Stats | a 208 px minimum per stat card | at 1280 the Back Office's five stat cards wrapped 4 + 1 |

## Decision

1. **One rhythm, 20 px** (`--space-7`): between a page's sections, between cards in a grid, and inside every card (stat, plan, add, chart, list; flush tables start 20 px in). A card's body starts 16 px (`--space-6`) under its header.
2. **The 4 px grid between separate things.** The half steps `--space-1` (2 px) and `--space-3` (6 px) are kept only inside one control (a segmented track, a switcher) or between the lines of one text block (a stat's number and caption). Everywhere else they become 4 or 8.
3. **One start line in the column, 24 px:**
   - the brand row starts at `--space-8`;
   - the workspace card and the person's card use 8 × 12 padding, so their tiles line up with the row icons;
   - the column widths (232 and 76) stay, both already on the grid.
4. **`--size-widget-min`: 208 → 168 px.** Five stat cards fit one row at 1280 (968 px of content, 5 × 168 + 4 × 20 = 920). The 40 px figures still fit (the widest, "1,284", is about 105 px of the 128 inside).
5. The page's bottom padding goes from 48 to 40, matching its sides.

## Consequences

- Every dashboard screen in the Studio and the Back Office shifts by a few pixels. All baselines are refreshed.
- The auth screens and the public site do not use these widgets and are unchanged.
