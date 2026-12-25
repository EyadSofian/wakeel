# Design review — inbox and deals dead ends (batch 1 of the 2026-12-25 product map)

Screens: inbox-thread (default, rtl, resolved, as staff) · deal-sheet (default, rtl) · connections (default, rtl).
Taken in light and dark, at 1440 and 1280. Opened and looked at: a sample in both languages and both themes, not every file.

## Pass 1

| # | Check | Result | Evidence |
|---|---|---|---|
| 1 | Accent use | pass | "Send", "Mark as won", the active tab and the selected row; the two new save buttons are neutral |
| 2 | Gradient, glow, decoration | pass | None added |
| 3 | Status colours | pass | Red only on sends that failed or may have failed, and on a connection's failed delivery |
| 4 | Dark hierarchy | pass | Deal sheet and staff inbox keep the light theme's order of emphasis |
| 5 | Weights and sizes | pass | Only existing classes and tokens |
| 6 | Sentence case | pass | "Value and expected close", "Save value and date" |
| 7 | Clipped or overlapping | pass | Connection cards stack inside their border; before, name, host and status ran out of it |
| 8 | Radii | pass | Cards and fields keep the existing ones |
| 9 | Shadows | pass | None added |
| 10 | Spacing | **fail** | In Arabic the line under the composer sat 8 px outside the text above it: its padding was written for left to right |
| 11 | Card grid | pass | Connections stay cards; the owner's layout, a few per agent |
| 12 | Icons | pass | None added |
| 13 | Selected and primary | pass | The selected conversation and "Send" are clear |
| 14 | Empty or cramped | pass | The amount and currency share a row, the date has its own |
| 15 | RTL | **fail** | Same fault as 10 |
| 16 | Names and errors | pass | A resolved conversation says "Your reply opens it again" |
| 17 | States | pass | Not changed; the empty, loading and error pictures were not opened again |
| 18 | Focus ring | pass | On the sheet's close button when it opens |
| 19 | Least considered element | noted | The English error text beside "Not sent" is cut short in Arabic. It is the provider's text and predates this change |

Fix made: the composer's bottom row uses logical padding.

## Pass 2

10 and 15 pass: in Arabic the line starts under the placeholder. The rest is unchanged.

## Baselines

The saved pictures were already out of date: an untouched screen (agency) differs too, by its sidebar icons. Only the 24 pictures of these three screens were refreshed, so they also take in the earlier inbox and icon redesign. The other inbox, contacts, channels, deals, tasks and agency pictures still differ and were left alone.
