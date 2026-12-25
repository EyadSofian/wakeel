# Design review: tickets in Desk (p56-5, ADR-139)

Screens: the list (`tickets`: default, empty, loading, error, Arabic), one ticket (`ticket-sheet`: default, loading, error, Arabic), solving (`ticket-solve`), a new ticket (`ticket-new`), the conversation's side panel (`inbox-ticket`), and the database form with our server's address (`integrations`, state `database`). Light and dark at 1280 and 1440: 68 pictures. Opened and looked at: 17, covering every state of every screen but the ticket's own loading state, which was seen while its error was still loading.

## Pass 1

| # | Check | Result | Evidence |
|---|---|---|---|
| 1 | Accent use | pass | Teal on one action: "New ticket", or "Take ticket" in the panel |
| 2 | Gradient, glow, decoration | pass | None added; the stat cards are the shared ones |
| 3 | Status colours | pass | Red only on urgent, amber on high and waiting |
| 4 | Dark hierarchy | pass | Subject, then the next action, then the facts |
| 5 | Weights and sizes | pass | Existing table, sheet and field styles |
| 6 | Sentence case | pass | "Wait for the customer", "What solved it" |
| 7 | Clipped or overlapping | **fail** | The table's header showed on top of the open ticket; the subject column was narrow with room to spare |
| 8 | Radii | **fail** | The last row's line ran past the card's rounded corner |
| 9 | Shadows | pass | Only the panel, the dialog and the switcher float |
| 10 | Spacing | **fail** | An empty strip above the table's header |
| 11 | Card grid | pass | Four stat cards in one row |
| 12 | Icons | pass | One outline set; channels use their marks |
| 13 | Selected and primary | pass | Once taken, "Solve" becomes the primary action |
| 14 | Empty or cramped | pass | Each view says what its emptiness means |
| 15 | RTL | **fail** | Arabic subjects in the English page lost their beginning, not their end |
| 16 | Names and errors | **fail** | "Open ticket 42" beside a badge that also said "Open" |
| 17 | States | **fail** | The error picture showed loading, because it was taken before the retries ended |
| 18 | Focus ring | pass | Rows open with Enter and Space and show the ring |
| 19 | Least considered element | **fail** | The date was cut in the middle of the time |

Fixes: the table keeps its own layer and is clipped by its card; the subject takes the free room and is cut in its own direction; the row date is short; the link is "Ticket 42"; the picture waits for the real error.

## Pass 2

All 19 pass on the retaken pictures.

## Known and left

- The agent's "asked for a person" line in the conversation is in the language the agent wrote it in.
- On a phone the table scrolls sideways inside its card, as the deals table does.

## Behaviour checked in the browser

Four flows: open from the list with the keyboard, take, change priority, solve with a note, reopen; the list follows its view and a new ticket opens once it exists; from a conversation to its ticket and back, and opening one from a conversation; someone who may only read is offered no change.

| Metric | Score /10 | Evidence |
|---|---:|---|
| Enterprise Quality | 9 | One unsolved ticket per conversation is enforced by the database; history cannot be edited |
| Best Practices | 9 | Revisions on edits, one lock order, one transaction with the handoff |
| Performance | 9 | The page and its words load on their own; first load stays within 197.0 KB |
| Security | 9 | Two-tenant test on both tables; a colleague's ticket is "not found"; the audit log holds no text |
| DRY | 9 | Taking, waiting and solving are the conversation's own actions |
| Clean Code | 9 | How a ticket follows its conversation is a pure function with a table of tests |
| UX | 9 | The next step is the first button, and the conversation is one press away |
