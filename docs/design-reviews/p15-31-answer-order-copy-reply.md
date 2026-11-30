# Design review — p15-31 answer order, copy and reply, glued directives (ADR-069)

Reviewed on 2026-11-30 against a local fake Bridge that replays four real production replies through the real protocol reader (the fast model's two glued replies, the glued exit from 2026-11-16, and the BIM answer of text, picture, then choice), mobile 375×812 and desktop 1280×800, RTL, light theme only (ADR-064). The `pnpm studio:shots` loop does not cover `apps/demo`; this review is from screenshots taken in the browser pane.

| # | Check | Result | Evidence |
|---|---|---|---|
| 1 | Tokens only | pass | no new colours or sizes; copy and reply moved from `h-control-sm` to the existing `h-control` |
| 2 | Decoration | pass | nothing added: no gradient, glow or shadow |
| 3 | Shadows | pass | unchanged |
| 4 | RTL | pass | buttons, the picture and the copy/reply row mirror; Latin names (Revit, Navisworks) stay left-to-right inside Arabic lines |
| 5 | Empty state | pass | welcome screen unchanged |
| 6 | Loading | pass | a MutationObserver over the whole session recorded 0 frames with `:::` or `{"options` while the glued replies streamed |
| 7 | Error | pass | refused clipboard now says "تعذّر النسخ" instead of doing nothing |
| 8 | Focus | pass | reply puts the cursor in the message box inside the same tap (checked: `document.activeElement` is the box) |
| 9 | Width | pass | answers stay in `max-w-chat-column` on desktop |
| 10 | Breakpoints | pass | mobile and desktop screenshots, same order |
| 11 | Images | pass | the course picture leads its answer, above the details card |
| 12 | Order | fail → fixed | first pass moved questions last; "ما اسمك الكريم؟" then read above the question it follows. Only pictures move now |
| 13 | Copy and reply | fail → fixed | they took only the last message ("كيف تحب أن نكمل؟") and pasted `**`; now one row per answer copies all of it as plain text |
| 14 | Persistence | pass | after a reload the order and one copy/reply row per answer (4 for 4 answers) hold |
| 15 | Copy | pass | sentence case, no exclamation marks; "اتنسخت" and "تعذّر النسخ" |
| 16 | Long text | pass | the long BIM answer wraps; the copy/reply row sits under its buttons |
| 17 | Touch targets | fail → fixed | copy and reply were `h-control-sm` with `px-2`; now `h-control` with `px-3` |
| 18 | Dark mode | n/a | the demo page is light only by ADR-064 |
| 19 | Motion | pass | no new animation values |
