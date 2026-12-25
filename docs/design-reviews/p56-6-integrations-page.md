# Design review: one Integrations page and the settings frame (p56-6, ADR-140)

Screens: Integrations (`integrations`: 24 states, from the list and its empty, loading, error and Arabic states to each connect form, both side panels, a search and a search with no match), all seven settings pages, the agent's own Integrations page (`connections`), and the main column (`rail`). Light and dark at 1280 and 1440. Opened and looked at: 31 pictures, plus the page at 900 and 390 wide.

## Pass 1

| # | Check | Result | Evidence |
|---|---|---|---|
| 1 | Accent use | pass | Teal only on the panel's first action and in dialogs; Connect on twelve cards is a quiet button |
| 2 | Gradient, glow, decoration | pass | None; Instagram's mark is its flat colour |
| 3 | Status colours | pass | Green, amber and red only on state dots, always with words |
| 4 | Dark hierarchy | pass | White logo tiles lead the eye down the rows |
| 5 | Weights and sizes | pass | Page title, section title, name, line |
| 6 | Sentence case | pass | "Data and developers", "Check connection" |
| 7 | Clipped or overlapping | **fail** | The table's header showed over the open panel; "Answered by Store as…"; the agent page's last column ran off the card; a phone number cut without an ellipsis at 1280 |
| 8 | Radii | pass | One radius for cards, table and setting boxes |
| 9 | Shadows | pass | Only the panel and dialogs float |
| 10 | Spacing | pass | One gap between sections on every settings page |
| 11 | Card grid | pass | Four across at 1440, three at 1280, equal heights |
| 12 | Icons | **fail** | Odoo's and Zoho's logos are words and could not be read at the size of the others |
| 13 | Selected and primary | pass | The open settings page is filled in its column |
| 14 | Empty or cramped | pass | "Nothing connected yet" says what to connect first |
| 15 | RTL | **fail** | An Arabic channel name in the English page sat at the far side of its column |
| 16 | Names and errors | **fail** | An agent still loading showed as its id; Billing said the same thing twice |
| 17 | States | pass | The catalogue stays usable while the list loads or fails |
| 18 | Focus ring | pass | Rows open with Enter and Space; focus returns to the Connect button |
| 19 | Least considered element | **fail** | Searching "SAP" found WhatsApp; the browser's blue clear cross sat in the search box |

Fixes: the shared side panel has a layer of its own, so no sticky header can show over it on any page (the deals table had the same fault, see below); the details column takes its width and is cut with an ellipsis; the delivery's date goes under its state; word logos use most of the tile; names keep their direction inside a start-aligned line; the id is never shown; a search matches the beginning of words.

## Pass 2

All 19 pass on the retaken pictures.

## Known and left

- At phone width the main column still takes its full width. That is true of every Studio page and is not changed here.
- `tests/perf.spec.ts` (the 300-node canvas) fails here and on `main`: it waits for a mark that left the source with ADR-079's rebuild. It was not touched, so the canvas budget is not measured by it.
- The pictures of other pages (agents, inbox, deals and so on) show the old column and were not retaken.

## Behaviour checked in the browser

141 flows pass. Seven are new. Four for the page: the old channels address and an agent's link; changing a channel's agent from the keyboard; problems first and delete asking first; a builder who may not manage channels sees apps only. Three for the panel (`side-panel-layer.spec.ts`): every point of an open panel belongs to it, over the deals, tickets and integrations tables. With the fault put back, deals and integrations fail. It showed only where motion is off, because the page's entrance otherwise gives it a layer. No serious or critical accessibility finding (WCAG 2.1 AA, axe) in any Integrations state.

| Metric | Score /10 | Evidence |
|---|---:|---|
| Enterprise Quality | 9 | One list of everything connected with its state, problems first, and a panel for each |
| Best Practices | 9 | Links with addresses, a redirect for the old one, semantic table, dialogs that return focus |
| Performance | 9 | First load falls from 197.0 to 196.6 KB; the page and its words load on their own |
| Security | 9 | No API or permission change; each part asks its own permission; no secret is shown |
| DRY | 9 | Two pages became one; one mark, one card, one row and one facts list, shared with the agent's page |
| Clean Code | 9 | Catalogue, states, order and search are pure functions with tests |
| UX | 9 | What needs a person is the first row; a channel's agent is changed in place |
