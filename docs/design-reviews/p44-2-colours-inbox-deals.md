# Design review: colour jobs, the Inbox on four panes, the Deals board (ADR-118, ADR-119)

**Screens:** `agents-home`, `inbox`, `inbox-thread`, `deals`, `deal-sheet`, `tasks`, `channels-create`, and every other Studio screen that shows a stat card.

**Shots:** `apps/studio/tests/__baselines__/`. All 1,722 Studio baselines were re-shot with `--update-snapshots=all`. This was required because the tokens changed. The Inbox and CRM shots were then taken again on a private port (4199), because port 4173 was serving another session's build.

## What was looked at, and what changed because of it

Shots opened and read:
- `agents-home-default-light-1440`
- `inbox-default-dark-1440`
- `inbox-thread-default-light-1440`
- `inbox-thread-rtl-dark-1280`
- `deals-default-light-1440`
- `deals-default-dark-1280`
- `deals-rtl-dark-1280`

| Finding | Action |
|---|---|
| Home: "Errors this week" turned blue when the second stat card moved to `info`. Blue is for people and records (ADR-118 §1), not errors. The same was true of the test-tokens card on Usage. | Both cards went back to `neutral`. The `info` tone stays on people and records: Team on the agency page, Today on Tasks, No next step on Deals. |
| Inbox at 1440 with a conversation open: views 220 + list 340 + contact 320 left the conversation 328 px. The name dropped out of the header and the handler pill wrapped onto two lines. | Below 1536 px, the views pane gives way while a conversation is open. The list title becomes a view picker. The list starts at 320, and the handler pill no longer wraps. The conversation is now about 570 px at 1440. |
| Dark: the views pane was the same black as the rail. | The views pane uses `--bg-subtle`. |
| The contact pane still used the old green "With a person" badge, so the colours did not match the list. | It uses the same handler pill as the list: turquoise for the agent, blue for a person, orange while waiting. |
| The fold control for the contact pane floated over the thread header's actions. | It now sits at the end of the header row, passed in by the screen. |
| Deals, first pass (stage colour on each column's top edge, big stat cards, board half the height): Eyad's review was "very bad: big boxes, small deals; I want to move them left and right; no colours on top; more enterprise". | The board was rebuilt (see the next section). |
| Deals: a column with no value showed "—". | The total is left empty. The row keeps its height, so the columns stay aligned. |
| `channels-create` failed on `main` before this work: the spec clicked a "Connect a channel" button that the Channels redesign had removed. | The spec opens the Website chat tile in the "Connect a channel" section. |

## The Deals board after Eyad's review

- **One toolbar:** the title, the pipeline picker, a segmented control (Open, No next step, Won, Lost), search and New deal. The floating switcher at the foot of the page was removed.
- **The four figures** are one row of label-over-number pairs separated by hairlines, the size of a table header. They replace the four 210 px stat cards.
- **The board** fills the rest of the screen and scrolls on its own. Columns are 296 px, neutral, with no stage colour. The only colour on the board is the accent on the column a dragged deal will land in.
- **Each deal card** shows, in order:
  - the title, clamped to two lines, with the value on the same line;
  - the customer;
  - the next step, or "Needs a next step" in the warning colour;
  - a footer with the owner's avatar and the days in the current stage.
- **Moving a deal:**
  - by drag and drop;
  - or, with the card focused, by Shift with the left or right arrow, which follows the reading direction in Arabic.
  - Each move sends the card's revision, and the card moves at once.
  - If the stage requirements refuse the move, the card goes back and the reason above the board names what is missing.

## Second review by Eyad, and what changed

Eyad's verdict on the first push: the orange line and the orange unread count by the messages look bad; inside the conversation and the contact profile (the failed-send field, "Send again", Mai Abdullah's profile) nothing is aligned and nothing reads as enterprise; and the Deals figures row looks very bad.

| Finding | Action |
|---|---|
| The orange edge and orange count on unread rows. | Both removed. An unread row shows its name and time in bold, plus a small turquoise count. The "Unassigned" pill and the view counts are neutral. |
| Messages: three different layouts (a bubble, a free-floating red sentence, a separate "Send again" button). | One layout for every message: a bubble, then one meta line on the same side (author, time, delivery). The customer is on the start side in white. On the end side, the agent's replies are turquoise and a person's are grey. Events sit between hairlines. A failure is one line: icon, "Not sent", the reason (truncated, with the full text in a tooltip) and an inline "Send again". |
| Notes centred in grey, easy to mistake for a message. | Notes sit on the end side with a dashed border and a "Private note" label. |
| The composer: loose tabs, a textarea and a button. | One bordered box: underline tabs (Reply, Private note), the text, then a bar with the hint and Send. A note is dashed. Two lines tall, so the conversation keeps its room. |
| The contact profile: everything centred, with buttons, labels and values at different alignments. | A header at the same 64 px height as the other panes' headers: avatar, name and channel. Then sections with a heading (Contact, Conversation, Follow up, Earlier conversations) and hairlines between them. Every field is a row in one grid: label on the start side (104 px, `--size-props-label`), value on the end. The two follow-up buttons share one row. |
| The Deals figures row. | Removed. The open value is a quiet line beside the title ("EGP 143K · SAR 12K open"), and the counts sit inside the view control ("Open 5", "No next step 3"). Won in 30 days belongs in the reports (ADR-119 §5). |

Eyad approved the result from the shots ("Lock it in"), and every Inbox and CRM state was re-shot after that.

## Bug found on the way

`problemFrom` in `packages/web/src/api.ts` dropped the problem document's `params`. Because of this, the deal sheet's "Fill in {missing}" message never named the missing fields in production. `params` is now kept, and a test in `packages/web/test/api.test.ts` covers it.

## Tests

- `apps/studio/tests/deals-board.spec.ts` (flows project) runs two tests against the mock API:
  - the keyboard move, which checks the target stage and the `If-Match` revision;
  - a drag onto a stage the deal does not qualify for, which checks that the card stays put and the alert names "value".
- `apps/studio/src/routes/crm/model.test.ts` gains tests for `neighbourStage`, `daysInStage` and `withPendingMoves`.
- `tools/contrast.ts` has 56 new pairs. `pnpm ui:contrast` passes all 142.

## Not reviewed

- The 19-question checklist was not answered one question at a time for every state.
- The empty, loading and error shots of the Inbox and Deals were generated and compared but not opened one by one.
- No motion review was done for the drag, the pane folding or the resizing.
- The narrow layout (below 960 px) was not shot.
- Saved views, Unreplied, snippets, mentions, close categories, lifecycle stages, the table view of deals and weighted totals are not built yet. They follow as their own PRs (ADR-119 §6).
