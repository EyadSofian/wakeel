# Design review: databases as sources (p56-3, ADR-137)

Screens: the connection form (`integrations`, state `database`), an agent's lookup card (`database-lookup`) and a knowledge source (`database-source`). The last two have seven states each: default, values, empty, loading, error and two in Arabic. All in light and dark at 1280 and 1440. Opened and looked at: 19 of the 64 pictures, covering every state at least once. Not every file was opened.

## Pass 1

| # | Check | Result | Evidence |
|---|---|---|---|
| 1 | Accent use | pass | Teal only on the one primary button and the focus ring |
| 2 | Gradient, glow, decoration | pass | None added |
| 3 | Status colours | pass | Red only on a refused query |
| 4 | Dark hierarchy | pass | Query, then its help, then the tables and rows |
| 5 | Weights and sizes | pass | Field and table styles that exist; queries and column names in the code face |
| 6 | Sentence case | **fail** | "No Database account is connected yet", "Connect Database" |
| 7 | Clipped or overlapping | **fail** | "Filled by" was cut to "The agent," in the inspector |
| 8 | Radii | pass | Existing tokens |
| 9 | Shadows | pass | Only the dialog floats |
| 10 | Spacing | **fail** | "Values in the query" touched the first card below it |
| 11 | Card grid | pass | The app list keeps its rows |
| 12 | Icons | pass | One outline set; a database has a neutral mark, since it belongs to no brand |
| 13 | Selected and primary | pass | "Add source" or "Connect", never both |
| 14 | Empty or cramped | pass | With nothing connected, the form says so and offers Connect in place |
| 15 | RTL | **fail** | The arrow of the two column lists sat on top of the text |
| 16 | Names and errors | **fail** | "Expected a int_ id" for a missing account; "Write a query." far below the query; "Try the query in the Studio" shown in the Studio |
| 17 | States | pass | Loading, empty, refused and cut-off answers each have words |
| 18 | Focus ring | pass | Shared fields; the two scrolling regions take focus |
| 19 | Least considered element | **fail** | "Show tables" looked like text and stood out of line with the fields |

Fixes: the two choices stack; the heading is spaced; the lists follow the page direction; "Connect a database", "No database is connected yet" and "Choose an account."; a query's problem is under the query, and only once someone has typed; "Correct the query, then try it again."; "Show tables" is a button.

## Pass 2

All 19 pass on the retaken pictures. The 56 pictures of the two new screens were taken twice and matched.

## Known and left

- A card that is not filled in yet is not drawn on the canvas until the draft can save. This is how every card behaves today.
- On the knowledge page, "All knowledge bases" and the list of file types are under the contrast limit in light. They were there before and are not part of this change.
- 917 pictures of other screens no longer match their baselines. In the 34 that were measured, the difference is the side rail (p56-1 and p56-2) and the approval field (ADR-128). This change updates only the screens it touches.

## Behaviour checked

- Browser, 4 new flows: a pasted connection string fills the form and is emptied; MongoDB by name, and a server given by number; a lookup from the library to the saved card, where the customer's phone never reaches the model's inputs; rows as knowledge with a schedule.
- Server: see the pull request.

| Metric | Score /10 | Evidence |
|---|---:|---|
| Enterprise Quality | 9 | Every failure has words and a fix; the query is tried on real rows before it is saved |
| Best Practices | 9 | One editor for both places; the form checks with the same code the server runs |
| Performance | 9 | First load 196.5 KB of 197.0, the same as before: the editor and its words load with the screens that use them, and the agent settings page now carries its own words |
| Security | 9 | The model never sees the query, the credentials or the values the platform fills; the pasted string is hidden and dropped |
| DRY | 9 | Connection dialog, cards and account picker are reused |
| Clean Code | 9 | What the form knows about a query is a pure module with tests |
| UX | 9 | Tables beside the query, columns offered from the rows |
