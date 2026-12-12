# Design review: p28-5, page cards under agent replies (ADR-093)

**Screens:**
- `agent-test-cards`, the Studio test chat: an Arabic question, an Arabic answer and three page cards. The third card's picture fails, so it shows the title-card fallback.
  - States: default, `focus` (the first card focused from the keyboard), and `rtl` (the interface mirrored, as choosing Arabic does).
  - Light and dark, at 1440 and 1280.
- The public demo widget, phone width (390), Arabic, light and dark.

**Shots:**
- `apps/studio/.shots/agent-test-cards/` from `playwright test --project=shots tests/agents-shots.spec.ts -g agent-test-cards`. The 12 baselines are in `apps/studio/tests/__baselines__/agent-test-cards-*.png`.
- The demo shots come from a scratch Playwright run against the built demo server, with the Bridge stream mocked. The ones referenced are copied to `docs/design-reviews/p28-5/`.

**Mock data:** synthetic course and branch pages (`apps/studio/tests/agents-fixtures.ts` `PAGE_CARDS`). The pictures are flat SVG shapes served by the test, so no customer data or site is touched.

## Pass 1

| # | Check | Result | Evidence |
|---|---|---|---|
| 1 | Accent use | pass | The accent is only on the host link line ("academy.example.test" with the open icon), which is a link. |
| 2 | Decoration | pass | No gradient or glow; the card is a surface with a hairline border. The colour in the shot is the page's own picture. |
| 3 | Status colour | pass | No status colour on the cards. |
| 4 | Dark hierarchy | pass | In dark the card surface sits above the canvas with the same hairline, and the title stays primary while the price line is secondary (`default-dark-1440`). |
| 5 | Weights and sizes | pass | Title `text-content` semibold, line `text-small`, host `text-small`: tokens only. |
| 6 | Sentence case | pass | No new labels; the host name is shown as written. |
| 7 | Truncation | fail | At 1280 the cards were 288 px wide (the node size), so only one and a half fit in the chat column, and the second title was clipped mid-word at the column edge. |
| 8 | Radii | pass | `rounded-lg`, the same as the bot bubble above it. |
| 9 | Shadows | pass | None; the card does not float. |
| 10 | Grid | pass | `gap-3` between cards, `p-4` inside, `gap-1` between lines. |
| 11 | Card grid vs table | pass | A sideways row of two or three page links, not a grid standing in for a table. |
| 12 | Icons | pass | One lucide `ExternalLink` at `size-icon-sm`, stroke 1.75, as on the existing card buttons. |
| 13 | Selected and primary | pass | The whole card is the one action (open the page), and the link line says so. |
| 14 | Empty space | pass | The picture has a fixed height (`h-card-media`), so a card that is still loading keeps its place and the text above never moves. |
| 15 | RTL | fail | Two faults in an Arabic card. The title was right-aligned while the price line and the host were left-aligned. In the mirrored interface, "12,500 EGP · 2027-01-15" reordered to "EGP · 2027-01-15 12,500". |
| 16 | Names and copy | fail | One price read "12500 EGP" next to "8,900 EGP": the page's raw JSON-LD amount was shown unformatted. |
| 17 | States | pass | Loading: the picture frame shows `bg-subtle` until the picture arrives. Failed picture: the third card is a title card with no empty frame. No cards: nothing is drawn. Long content: the title and line are clamped to two lines. |
| 18 | Focus ring | fail | No shot has a focused card. The code gives the card a `focus-visible` accent outline, but no screenshot proves it. |
| 19 | Unconsidered element | fail | The wide 288 px card from #7. |

## Fixes

- **#7, #19:** in a row, cards are `w-3/5 max-w-node-compact` (236 px). At 1440 two cards and part of the third show; at 1280 two cards show. A single card keeps `max-w-node`.
- **#15:**
  - The card's text block takes its direction from the title's first strong letter (`textDirection`). An Arabic title, its line and its link now align together.
  - The short line is its own `dir="auto"` span, so a Latin price inside an Arabic card does not reorder.
  - An English title such as "Revit Structure للمهندسين…" stays left-aligned with its line.
- **#16:** `pageCard` formats a plain amount with grouping ("12500" → "12,500", "3499.00" → "3,499"). An amount the page already formatted is left as written.
- **#18:** a `focus` state now shoots the first card focused from the keyboard. The first try showed the ring clipped to a partial line by the row's sideways scroll, and padding the row did not cure it. The card now draws its ring inside itself, over the picture (`after:ring-inset`), and `.wk-focus-inset` turns off the global outer outline, following the existing `.wk-focus-underline` pattern.

## Pass 2

| # | Check | Result | Evidence |
|---|---|---|---|
| 1 | Accent use | pass | Unchanged: only the link line. |
| 2 | Decoration | pass | Unchanged. |
| 3 | Status colour | pass | Unchanged. |
| 4 | Dark hierarchy | pass | `default-dark-1440`: title, line and link keep their order of weight on the dark surface. |
| 5 | Weights and sizes | pass | Unchanged. |
| 6 | Sentence case | pass | Unchanged. |
| 7 | Truncation | pass | `default-light-1280`: two whole cards fit beside each other. The third peeks in from the edge as the row's scroll cue; titles wrap to two lines ("Revit Structure للمهندسين / الإنشائيين") instead of being cut. |
| 8 | Radii | pass | Unchanged. |
| 9 | Shadows | pass | Unchanged. |
| 10 | Grid | pass | Unchanged. |
| 11 | Card grid vs table | pass | Unchanged. |
| 12 | Icons | pass | Unchanged. |
| 13 | Selected and primary | pass | Unchanged. |
| 14 | Empty space | pass | In the demo at 390 (`p28-5/demo-cards-ar-light-390.png`), the cards sit right under the answer and the copy and reply tools follow them. |
| 15 | RTL | pass | `rtl-light-1440`: the row runs right to left, and the Arabic card's title, "12,500 EGP · 2027-01-15" and the link align right. The failed picture leaves the "فرع مدينة نصر" title card at the row's end. |
| 16 | Names and copy | pass | "12,500 EGP · 2027-01-15" and "8,900 EGP · 2027-02-01" read alike. |
| 17 | States | pass | Unchanged. |
| 18 | Focus ring | pass | `focus-light-1440`: a complete accent ring follows the focused card's rounded corners, picture included, with no clipped second line. |
| 19 | Unconsidered element | pass | The cards are fine. Outside this change, the run panel's durations mirror in the Arabic interface ("ms 380", "s 1.7"). That predates this task and is listed as a follow-up in the PR. |

**Open** (both predate this change):
- The run panel's durations mirror in the Arabic interface (#19 above).
- The demo page does not follow the dark scheme: its dark shot is identical to the light one. The demo has always been light only.

## Pass 3: after the Studio design review

The Studio design session reviewed `default-light-1440` on #267 and found a fail on #7 and #19. The third card was cut off at the chat column's edge, mid-text, and nothing showed that the row scrolls, so it read as a layout bug.

**Fixes**
- **Studio** (the test chat and the dock, `studio` look): two or three cards wrap to as many whole `node-compact` columns as fit. At 1440 and 1280 that is two, with the third under them. No card is ever cut.
- **Phone widget** (`chat` look): stays a swipe strip, with the next card peeking in by the same share (`w-3/5`).
- **Run panel**, fixed in passing: the durations and counts mirrored in the Arabic interface ("ms 380", "s 3.9"). They are now `<bdi dir="ltr">`, as p24-2 did on Build, and the step detail ("4 passages found") is `dir="auto"`.

| # | Check | Result | Evidence |
|---|---|---|---|
| 7 | Truncation | pass | `default-light-1440` and `default-dark-1280`: two whole cards side by side and the third, the title-card fallback, under them. Nothing is clipped. |
| 15 | RTL | pass | `rtl-light-1440`: the cards wrap from the right. The run panel reads "380 ms", "1.7 s", "3.9 s · 2 model calls · 1 tool call". |
| 19 | Unconsidered element | pass | None in the cards. In the run panel, the "Thinking" rows' model line (Latin) starts on the left under an Arabic interface. That is correct for its text, and the row stays readable. |

All other checks are unchanged from pass 2.

**Baselines:**
- The 12 `agent-test-cards-*` baselines are re-shot.
- No other agent baseline changed with this fix: they shoot the run panel only in the English interface.
- The Build screens' shots (`agent-build-tool`, `agent-build-run`, `agent-build-model`) differ by about 1% between runs, in the React Flow graph's text, and a different set fails each run. That flake was there before this change and is not touched here.
