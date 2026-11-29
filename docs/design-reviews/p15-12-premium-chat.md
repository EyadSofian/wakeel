# Design review — p15-12 premium demo chat (ADR-064)

Reviewed on 2026-11-30 against a local fake Bridge (scripted replies: streamed text, a price card with a picture, a carousel, a table with thumbnails), mobile 375×812 and desktop 1280×800, RTL (the page is `lang="ar" dir="rtl"`), light theme only (pinned by ADR-064). The full `pnpm studio:shots` loop does not cover `apps/demo`; this review is from the screenshots taken in the browser pane.

| # | Check | Result | Evidence |
|---|---|---|---|
| 1 | Tokens only | pass | `tools/lint-rules/tokens-only.ts` clean; two new size tokens via ADR-064 |
| 2 | Decoration within ADR-033 | pass | glass only on the header bar and the floating composer; no gradient or glow |
| 3 | Shadows only on floating or card surfaces | pass | `shadow-node` on cards and starter chips, `wk-glass` on the composer |
| 4 | RTL | pass | bubbles, avatar and price rows mirror; numbers and Latin names stay left-to-right inside |
| 5 | Empty state | pass | welcome screen with avatar, one line and four starters |
| 6 | Loading | pass | typing dots under the avatar; streamed text without half-written table rows or images (`settledText`) |
| 7 | Error | pass | unchanged `TranscriptError` banner and the late-reply problem |
| 8 | Focus | fail → fixed | the global unlayered focus outline drew a square inside the pill; moved to `focus-within` on the pill with `wk-focus-underline` |
| 9 | Width | fail → fixed | `max-w-3xl` never existed under the token theme; the column now uses `max-w-chat-column` |
| 10 | Breakpoints | fail → fixed | `sm:` does not exist under the token theme; starters wrap instead of a two-column grid |
| 11 | Images | pass | course picture 160 px tall, cropped; table thumbnails sized by the cell; https only |
| 12 | Card hierarchy | pass | title, label/value rows, cohort as a detail line, one primary pill button |
| 13 | Carousel | pass | snap scrolling, the next card peeks at the edge |
| 14 | Tables | pass | framed panel, header on `bg-subtle`, scrolls inside the bubble when wide |
| 15 | Copy | pass | sentence case, no exclamation marks; Arabic copy reviewed |
| 16 | Long text | pass | words wrap inside bubbles and cells |
| 17 | Touch targets | pass | buttons use `h-control`/`h-control-sm`, composer send is `size-control` |
| 18 | Dark mode | n/a | the demo page is light only by ADR-064; the Studio still has both |
| 19 | Motion | pass | no new animation values; existing transcript motion tokens |
