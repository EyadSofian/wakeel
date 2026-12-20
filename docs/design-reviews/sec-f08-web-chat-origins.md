# Design review: web chat warns when any site can open it (security audit F-08)

Screens: `web-chat-install-open` (anyOrigin, rtl) and `web-chat-install` (default, rtl, re-shot for the help line), light and dark, 1440 and 1280 (16 shots)
Tool: `web-chat-shots.spec.ts` on a private port. I opened every PNG and looked at it.

## Pass 1

| # | Check | Result | Evidence |
|---|---|---|---|
| 1 | Accent use | pass | No accent added. The amber is the warning Banner's status colour. |
| 2 | Gradient, glow, blur | pass | None. |
| 3 | Status colours only with a status | pass | Amber is used only when the list is empty, which is a real risk. With a list, the badges stay neutral (`web-chat-install`). |
| 4 | Dark hierarchy | pass | In dark the banner is deep amber with light text, and the section title still reads first. |
| 5 | Weights, sizes, caps | pass | The banner title is medium and the body regular, with no caps. |
| 6 | Sentence case | pass | "Any website can open this chat". The title has no full stop. |
| 7 | Truncation, overlap | **fail** | At 1280 the warning sat below the fold of the scrolling panel, so the shot never showed it. That's a test gap, not a layout bug, but the review couldn't see the state. |
| 8 | Radii | pass | Banner component radius. |
| 9 | Shadow on non-floating | pass | The banner is flat. |
| 10 | 4 px grid | pass | Same `wk-webchat__group` gaps as the sections around it. |
| 11 | Card grids where a list fits | pass | No new list. |
| 12 | Icon set | pass | The Banner's own warning line icon. |
| 13 | Primary action in one second | **fail** | The warning said what to do, but the way to do it was a sentence pointing at another page with no link. |
| 14 | Meaningless space or cramped | pass | The banner body wraps to two lines at 1440 and three lines in Arabic at 1280. |
| 15 | RTL | pass | Arabic is right-aligned with the icon on the right, and the text wraps cleanly. |
| 16 | Names match §3 | pass | "Channels" / «القنوات» is the page's own name. |
| 17 | Empty, loading, error, long | pass | Empty list → warning (this screen). Loading and error are the existing screen states, unchanged. |
| 18 | Focus ring | pass | Nothing new is focusable except the link, which uses the default link focus ring. |
| 19 | What looks unconsidered | fail | Items 7 and 13. |

Fixes:
- The shot now scrolls the warning into view.
- The help line ends with an "Open Channels" / «افتح القنوات» link (`text-accent underline`, the existing pattern in VersionsScreen).

## Pass 2

| # | Check | Result | Evidence |
|---|---|---|---|
| 1–6, 8–12, 14–18 | | pass | Unchanged. |
| 7 | | pass | The warning is fully visible in all 8 `web-chat-install-open` shots, including rtl-dark-1280. |
| 13 | | pass | "Open Channels" sits right under the warning, so the fix is one click away. |
| 19 | | pass | Nothing left. |

## ADR-129 follow-up (2026-12-21)

The screen is renamed `web-chat-install-closed` (states `noOrigin`, `rtl`). The warning now reads "No website can open this chat yet" / «لا يمكن لأي موقع فتح هذه الدردشة بعد», with one line saying the chat's own page and link already work.

I re-opened all 8 PNGs. Every one of the 19 checks still passes:
- the same Banner, link and spacing
- the title has no full stop
- the Arabic wraps on one body line at 1280

The first re-shoot passed in RTL for the wrong reason: the old Arabic phrase is part of the new one. The lookup now matches the whole new title, in both languages.

