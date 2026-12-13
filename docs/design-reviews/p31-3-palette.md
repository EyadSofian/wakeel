# Design review: p31-3, orange and neutral greys (ADR-096), and the agent's own row

**Requests:**
- Eyad, 2026-12-13, item 1: use the whole palette, and the greys read lilac.
- His follow-up the same day: "use the orange inside the interface, on the home and elsewhere".
- From that follow-up: the agent's icon led to the outer list, not back to the agent.

**Screens:**
- every Studio and Back Office screen (575 + 112 shots, all baselines refreshed);
- the public site's build and its browser test (19 of 19: routes, overflow, console errors, hero, pricing, menus, reduced motion).

**Images:** `p31-3/orange.png` (Studio home in light and dark, and the Back Office overview) and `p31-3/agent-row.png`.

## Pass 1

| # | Check | Result | Evidence |
|---|---|---|---|
| 1 | Accent | fail | The first draft used orange only on the plan card and the Back Office chart. Eyad asked for more inside the product. Added: the "Live agents" figure, the New agent plus, the workspace tile, and shares of a whole. |
| 7 | Truncation | fail | The new agent row showed "Agent". The screens' fixture opened an agent missing from the bot list, so the fixture now lists it. On an English page the Arabic name right-aligned; the label now isolates its direction in a `<bdi>` and keeps the row's alignment. |

## Pass 2

| # | Check | Result | Evidence |
|---|---|---|---|
| 1 | Accent | pass | Turquoise is still the only "act here" colour: buttons, links, focus, the current row, the main chart line. Orange marks the plan, a highlighted figure, "new", the workspace and shares. |
| 2 | Decoration | pass | No gradient, glow or blur. Shadows and the scrim are now neutral (chroma 0). |
| 3 | Status colour | pass | Quotas stay turquoise, then amber and red. Orange appears only on shares, which have no status. The Studio's error series stays red. |
| 4 | Dark hierarchy | pass | The plan card is the same orange in both themes, with ink text at 5.3:1. Orange tints in dark mix into neutral-900 (`orange.png`, top right). |
| 6 | Sentence case | pass | "New workspaces", "This agent". |
| 10 | Grid | pass | The legend sits at the chart's top end, and both lines share one scale, which a unit test covers. |
| 15 | RTL | pass | The legend and the second line mirror with the chart. The agent row reads right to left on Arabic pages (`agent-row.png`, right). |
| 16 | Names and copy | pass | "New workspaces" / "مساحات عمل جديدة". The agent row uses the agent's own name. |
| 17 | States | pass | Without a name (an archived agent missing from the list), the row reads "Agent". The bot list is fetched only while an agent is open. |
| 18 | Focus | pass | The agent row is a normal row link with the same focus ring. It is current on Build and Test, and Agents is current on the list. |
| 19 | Weakest element | pass | The Back Office legend is small (micro text). It repeats the tooltip and the card's week totals, so nothing relies on it alone. |

## Seven gates

| Gate | Score | Evidence |
|---|---|---|
| Enterprise quality | 9 | 687 shots, the public site's build and browser test, and 35 `@wakeel/ui` dashboard unit tests (one new). |
| Best practices | 9 | Orange has written rules in ADR-096: where it goes, and where it never goes. The chart's second series is in each day's accessible name. |
| Performance | 9 | No new request on most pages. The bot list is fetched only inside an agent and is cached by react-query. |
| Security | 9 | No new endpoint or field. The agent name is rendered as text in a `<bdi>`. |
| DRY | 9 | One `--highlight` family drives every orange use. One `data-share` rule colours every share bar. |
| Clean code | 9 | Doc comments on the new options (`scale`, `secondName`, `second`, `highlight`). The tinted greys are gone from the whole tree, checked by grep. |
| Shared components and design | 9 | `pnpm ui:contrast`: 86 of 86 pairs, including the five new orange pairs. |
