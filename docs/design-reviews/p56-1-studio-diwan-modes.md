# Design review: Studio and Diwan (p56-1, ADR-135)

Screens: rail (Studio and Diwan, open and folded, en and ar), inbox-thread, agent-conversations, tables, agency.
Taken in light and dark, at 1440 and 1280. Opened and looked at: both sides of the column in five combinations of language, theme and width; inbox-thread (light en 1440, dark ar 1280); agent-conversations (light en, dark ar); tables; agency in Arabic; and the switch with keyboard focus and "99+". Not every file was opened.

## Pass 1

| # | Check | Result | Evidence |
|---|---|---|---|
| 1 | Accent use | pass | Teal is on the current row's icon, the links and the focus ring. The current side is a neutral fill, so it does not compete with the current page |
| 2 | Gradient, glow, decoration | pass | None added |
| 3 | Status colours | pass | Orange only on the count, which is work waiting for a person (ADR-118). At zero there is no badge |
| 4 | Dark hierarchy | pass | The column keeps the same order: workspace, side, page |
| 5 | Weights and sizes | pass | Existing sizes and tokens |
| 6 | Sentence case | pass | "Setup", "See what the agent did", "Open in the inbox" |
| 7 | Clipped or overlapping | **fail** | With the keyboard on Diwan, the focus ring ran over the edge of the Studio half beside it |
| 8 | Radii | pass | The switch's halves sit inside its own border |
| 9 | Shadows | pass | None added |
| 10 | Spacing | pass | The switch lines up with the workspace card's edges |
| 11 | Card grid | pass | Not used |
| 12 | Icons | pass | Lucide; each side uses its first page's icon |
| 13 | Selected and primary | pass | One filled side and one current page |
| 14 | Empty or cramped | pass | "99+" fits beside "Diwan" in the open column |
| 15 | RTL | pass | Order, count and folded dot mirror; «الاستوديو» and «الديوان» both fit |
| 16 | Names and errors | pass | The link's name says the count in words |
| 17 | States | pass | Before the count arrives, or if it fails, the switch shows without a badge. A member without inbox access gets no switch |
| 18 | Focus ring | pass | Visible on the focused half; its position is check 7 |
| 19 | Least considered element | noted | On agent-conversations the channel text under a name is cut short in the narrow table. It predates this change |

Fix made: the ring is drawn inside the half, as on the column's rows.

## Pass 2

7 passes: the ring stays inside the Diwan half and no longer touches Studio, checked with "99+" on the rebuilt styles. The rest is unchanged.

## Behaviour checked in a browser

`tests/sides.spec.ts`, 10 flows: each side's rows; the other side opens where it was left; Settings keeps the side, also after a reload; staff land in Diwan and owners in Studio; the last side wins; the count and its absence at zero; the folded column by keyboard; no switch without inbox access; the link to a conversation in both directions; closing it, and a wrong id.

## Pictures

The saved pictures were already out of date (see `fix-inbox-deals-dead-ends.md`). Refreshed here: rail, inbox, contacts, channels, deals, tasks, pipelines, agent-conversations, agency and tables. Every other screen with a column still has its old picture and will differ by the switch. They were taken with Chromium headless shell 1259, because the version Playwright pins (1254) is not installed on this computer.

## Studio and Diwan

- Scope: the workspace column, the start page, the inbox context panel, the agent's conversations.
- What was changed: two sides and a switch; landing by last side, then role; links between the two copies of a conversation.
- Dead code removed: the unused `nav.customers` and `nav.sales` labels.
- Shared code improved: `usePageCopy` replaces Web chat's own helper and now serves Agency and Tables.
- Security checks: navigation only. Both new ids are read inside `withWorkspace`, behind the permissions those routes already ask for.
- Performance checks: Studio first load 196.3 of 197 KB. The count is one request a minute.

| Metric | Score /10 | Evidence |
|---|---:|---|
| Enterprise Quality | 9 | Ten browser flows; roles, both languages and the folded column covered |
| Best Practices | 9 | Real links with `aria-current`; keyboard and new tab work |
| Performance | 9 | Under budget, though only by 0.7 KB |
| Security | 9 | No new permission; the joins are by primary key inside the workspace |
| DRY | 9 | One groups builder for both sides; one helper for page words |
| Clean Code | 9 | The sides' rules are pure functions with unit tests |
| Shareable / Shared | 9 | The switch's frame parts live in `packages/ui` |

Verdict: PASS.
