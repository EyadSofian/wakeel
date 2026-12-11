# p20-5 landing fixes: price book fit, header, generic screens

Owner feedback, 2026-12-11: the price book did not fit the window and the sticky header covered it;
the landing screens showed a training company's course questions.

## First pass (before the fix)

| Check | Result | Evidence |
|---|---|---|
| Book fits a 1440 × 800 window | fail | 800 px book plus the 72 px header: the top of the pages and the folio row were cut off |
| Header does not cover content | fail | the sticky header sat over the upper 72 px of the open book |
| Backward turn lands in place | pass | mid-turn frames at 150, 300 and 450 ms show the leaf returning over the right-hand stack, cover centred at the end |
| Arabic book opens from the right | pass | page 2 on the right, 3 on the left; the cover spine is on the right |
| No company-specific content in shots | fail | `test-run.jpg` and `build-graph.jpg` showed a course price question and a courses agent |

## After

| Check | Result | Evidence |
|---|---|---|
| Book fits 1440 × 800, 1366 × 768, 1280 × 680 | pass | book zoomed to 0.83 / 0.795 / 0.68; pages, folios and the arrow row are all inside the window |
| Header steps aside while scrolling down | pass | `data-hidden` set after a 900 px wheel; it returns on a 300 px wheel up; Playwright asserts both |
| Backward turn to the cover stays inside the window | pass | site test checks the cover's box after Next then Previous at 1366 × 768 |
| Arabic at 1366 × 768 | pass | the open spread 2–3 reads right to left and fits with its controls |
| Reduced motion | pass | the header transition is off under `prefers-reduced-motion`; the book already turns instantly |
| Generic content | pass | the Studio fixtures are a fictional online store; the new crops show an order-status question and a customer-service agent |
| Tokens only | pass | the slide time is `--mk-header-slide` in the marketing tokens |
