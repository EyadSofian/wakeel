# p25-1 Archive an agent, restore it, delete it for good (ADR-090)

**Screens.** All shots come from `apps/studio/tests/agents-shots.spec.ts`, in light and dark, at 1280 and 1440.

| Shot | States |
|---|---|
| `agents-home` | default, empty, loading, error. Re-shot, because the toolbar gained the Agents / Archived switch |
| `agents-archived` | default (two archived agents, one Arabic–English name), empty, error |
| `agent-archive-dialog` | default, rtl. Opened from a live agent's ⋯ menu |
| `agent-delete-dialog` | default. Half of the name typed, so Delete permanently is still off |

The agent top bar's ⋯ menu got the same "Archive agent" item and dialog, so no new screen was needed for it.

**Fixtures.** The archived list has an Arabic-first mixed name ("مساعد الحجوزات · Bookings") archived today and an English one archived 28 days ago, a day from being purged.

## First pass

| # | Check | Result | Evidence |
|---|---|---|---|
| 7 | Truncation and overlap | fail | At 1280 the two full-size row buttons ("Restore", "Delete permanently") left too little room, so the Arabic-first name was cut to "…okings · مساعد الحجوزات" and the date line wrapped onto two lines |
| 15 | RTL | fail | In the archived list, the Arabic-first name took its own direction as a block and sat flush right, while the English date line under it sat flush left, so the row read as two columns |
| 15 | RTL | fail | The delete dialog showed the agent's name in the field's help line, a plain paragraph with no `dir="auto"`, against the rule for user-written text |
| 17 | States | fail | The `agents-archived` error shot showed the loading skeleton. The Studio retries a 500 twice before showing it, and the shot was taken first |

## Fixes

- **Row buttons (7).** Restore and Delete are compact buttons. The row says "Delete", and its accessible name is "Delete <agent> permanently". The dialog that follows is titled "Delete agent permanently". At 1280 the full name and the one-line date now fit.
- **Name alignment (15).** The name keeps `dir="auto"` and also gets `self-start`, so it lines up with the date line on the row's start side, whatever its own direction.
- **Name in the dialog (15).** The name moved into the sentence "To confirm, type <name>" inside a `<bdi dir="auto">`. The field keeps only its label.
- **Error shot (17).** The archived shot waits for "Something went wrong on our side" before it shoots.

## Second pass

| # | Check | Result | Evidence |
|---|---|---|---|
| 1 | Accent use | pass | On the new screens the accent appears only on New agent (the page's one primary) and the focus ring of the confirm field. The pressed "Archived" segment uses the muted fill, not the accent |
| 2 | Decoration | pass | No gradient, glow or blur was added. The dialogs use the existing Dialog surface and scrim (ADR-033) |
| 3 | Status colours | pass | Red appears only on destructive actions ("Archive agent", "Delete", "Delete permanently") and on the error banner |
| 4 | Dark hierarchy | pass | In `agents-archived` default-dark-1280 the list sits on `bg-surface` with hairline rows above the canvas, and the date line stays tertiary under the primary name |
| 5 | Weights and sizes | pass | Names are body semibold, date lines small, segment labels body medium. Nothing is all caps |
| 6 | Sentence case | pass | "Archive agent", "Archived (2)", "Restore", "Delete permanently", "No archived agents", "Type the agent's name to confirm" |
| 7 | Truncation and overlap | pass | At 1280 and 1440 both archived names and their date lines show in full on one line each. The dialog's third bullet wraps between words |
| 8 | Radii | pass | Compact buttons and the segmented control use 8, the list uses the table radius 14, and dialogs use 18 |
| 9 | Shadows | pass | Only the dialogs and the ⋯ menu carry a shadow; both float |
| 10 | Spacing | pass | Rows use the list padding of the existing dashboard table (28 / 24). The segmented control has the same height and gap as the view switch beside it |
| 11 | Card grids | pass | Archived agents are a dense list, not cards |
| 12 | Icons | pass | Phosphor `Trash` and `ArrowCounterClockwise` at 16 px. No emoji |
| 13 | Selection and primary action | pass | The pressed segment shows which shelf is open. Each dialog has one destructive action at the end, after Cancel |
| 14 | Empty space and cramping | pass | The empty shelf is one bordered panel with a title and one line saying what Archived is for. Row buttons are 32 px targets with an 8 px gap |
| 15 | RTL | pass | `agent-archive-dialog` rtl mirrors the dialog: the title, the bullets and the buttons swap sides, and the Arabic name stays right to left. Mixed names in the list line up with their date lines |
| 16 | Names and errors | pass | "Archive agent" and "Restore" are single verbs (§3). The api's refusals have a code, a title and a fix: `agent_archived` says how to restore or reconnect, and `agent_not_archived` says to archive first |
| 17 | States | pass | Archived has default, empty and error shots. Loading uses the list skeleton, two rows of avatar and lines (seen while the error is retried). The home's four states were re-shot |
| 18 | Focus ring | pass | `agent-delete-dialog` has focus in the confirm field, which shows the accent focus ring |
| 19 | Unconsidered element | pass | None left. The last one was the long red "Delete permanently" in every row, which shouted on a screen whose point is that nothing is lost yet. It is now a compact "Delete", and the dialog carries the word "permanently" |
