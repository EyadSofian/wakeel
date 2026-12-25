# Design review: Studio and Desk on a phone (p56-7, ADR-141)

Screens: 19 at 390 × 844, each light, dark, English and Arabic (`phone-*`, 76 pictures): agents, the agent list, build, test, conversations and one of them, usage, inbox, a conversation, its contact, tickets, a ticket, "More", tasks, contacts, deals, members, integrations, general. Opened and looked at: English light and Arabic dark of all 19.

## Pass 1

| # | Check | Result | Evidence |
|---|---|---|---|
| 1 | Accent use | pass | Teal on the open tab and each page's one main action |
| 2 | Gradient, glow, decoration | pass | None added |
| 3 | Status colours | pass | Badges keep their words |
| 4 | Dark hierarchy | pass | The bar is the column's own dark, the page above it lighter |
| 5 | Weights and sizes | **fail** | Four large number cards pushed the first ticket under the fold |
| 6 | Sentence case | pass | "All agents", "More" |
| 7 | Clipped or overlapping | **fail** | The customer's name was squeezed out of the conversation's header; "May have be…"; contacts and members ran off the side; Publish and the menu fell off the top bar in Build |
| 8 | Radii | pass | Unchanged |
| 9 | Shadows | pass | Only panels float |
| 10 | Spacing | **fail** | A row's second cell kept the table's inner margin |
| 11 | Card grid | pass | Two across everywhere |
| 12 | Icons | pass | One size in the bar |
| 13 | Selected and primary | pass | The open tab is teal and bolder |
| 14 | Empty or cramped | **fail** | The empty half of the inbox showed beside the list |
| 15 | RTL | pass | Bar, panels and Back mirror; names keep their direction |
| 16 | Names and errors | **fail** | "Conversations" was cut in the bar |
| 17 | States | pass | Lists keep their empty, loading and error blocks |
| 18 | Focus ring | **fail** | Closing "More" dropped the focus |
| 19 | Least considered element | **fail** | "Open run" in teal on white measured 1.92:1; the search boxes stopped short of the edge |

Fixes: number beside icon on short cards; the header puts the name first and actions on a second line; a failed send says why in full; contacts, members, conversations and the agents table are lists; the top bar shows only the agent's name, Test, Publish and the menu; "Watch" in the bar; focus returns to "More"; "Open run", an agent's changes and a deal column's chance use colours that pass.

## Pass 2

All 19 pass on the retaken pictures. No serious or critical accessibility finding (WCAG 2.1 AA, axe) in any of the 76.

## Behaviour checked in the browser

20 new flows (`phone.spec.ts`): every page at 360 px in both directions with no control cut off; the bar and "More"; a conversation read, answered and left; a ticket opened and its solve form reached; an agent tried and followed; the limit at 767 and 768 px.

Desktop: 257 pictures at 1440 px against `main`'s own build. 255 are the same; in two the drawing sits less than a pixel away.

## Known and left

- Measured in a desktop browser at a phone's size, not on a real phone.
- No notification when the page is closed. The Build drawing is not shown on a phone.
- Not looked at on a phone: knowledge, card editor, evals, data tables, web chat settings, pipelines, billing.
- `tests/perf.spec.ts` still fails here and on `main` (see p56-6).
- The committed desktop pictures of other pages still show the old column.

| Metric | Score /10 | Evidence |
|---|---:|---|
| Enterprise Quality | 9 | Every main page of both sides works with a thumb |
| Best Practices | 9 | Real links, one landmark, wide tables reachable by keyboard, 16 px fields |
| Performance | 9 | First load 196.9 of 197 KB, CSS 49.9 of 50; the bar loads only on a phone |
| Security | 9 | No API or permission change; the bar lists only what the member may open |
| DRY | 9 | The bar reads the column's own list; "More" is the column itself |
| Clean Code | 9 | One styles file and one hook; the bar's rows are a tested pure function |
| UX | 9 | One press to any of the day's pages; the reply box keeps the bottom of the screen |
