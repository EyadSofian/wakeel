# Design review — p15-33 pictures that arrive while the answer is written (ADR-070)

Reviewed on 2026-11-30 against a local fake Bridge that replays the production CFM answer through the real protocol reader (picture first, picture last, and a picture whose address fails), holding the messages until the reply ends as the worker does. Mobile 375×812 and desktop, RTL, light theme only (ADR-064). The browser pane does not load engosoft.com from a local page, so a picture from the demo's own assets stood in for the course picture. `pnpm studio:shots` does not cover `apps/demo`; this review is from screenshots in the browser pane.

| # | Check | Result | Evidence |
|---|---|---|---|
| 1 | Tokens only | pass | the placeholder height is the existing `min-h-card-media`; no new colours or sizes |
| 2 | Decoration | pass | nothing added |
| 3 | Shadows | pass | unchanged |
| 4 | RTL | pass | the picture leads the answer at full column width on both sizes; text under it stays right-aligned |
| 5 | Empty state | pass | welcome screen unchanged |
| 6 | Loading | fail → fixed | before (production, Eyad's screenshot and the timed run): the picture came at 17.5 s and was inserted above text already read, so the page jumped. After: it comes with the stream and holds `min-h-card-media` on `bg-subtle` until it loads (seen in the first local run, where the pane could not reach engosoft.com) |
| 7 | Error | fail → fixed | before, by the code (not reproduced): a picture that failed kept an empty bordered frame. After: it is asked for once more (`?retry=1`, seen in the page's resource timings) and then left out, and the answer reads on (screenshot) |
| 8 | Focus | pass | unchanged; the message box keeps focus after sending |
| 9 | Width | pass | `max-w-chat-column` on desktop |
| 10 | Breakpoints | pass | mobile and desktop screenshots, same order |
| 11 | Images | fail → fixed | before: shown only with the final messages (8.5 s locally, 17.5 s in production). After: picture first, shown at 2.6 s while the details still stream (status still "يفكّر…"); picture last, at 6.9 s |
| 12 | Order | pass | the streamed picture sits above the text of its answer; its final message takes its place without moving |
| 13 | Copy and reply | pass | unchanged; they wait until the answer is complete |
| 14 | Persistence | pass | the streamed picture is never saved; the final image message is, as before |
| 15 | Copy | pass | no new words |
| 16 | Long text | pass | the long CFM answer streams under the picture |
| 17 | Touch targets | pass | unchanged |
| 18 | Dark mode | n/a | the demo page is light only by ADR-064 |
| 19 | Motion | pass | no new animation values |
