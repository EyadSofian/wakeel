# Design review: p31-1, "Back to sign in" above the heading

**Request:** Eyad, 2026-12-13. On Take a demo, move "Back to sign in" from the top bar (between the logo and the language control) to just above the heading.

**Applied to:** both screens that have a way back, Take a demo (sign-up) and Forgot password, so the pattern is one. The top bar now holds only the brand, the language and the theme.

**Shots:** 114 of 114 auth shots, with baselines refreshed: every screen and state, light and dark, at 1440, 1280 and 390. Image: `p31-1/back-link.png`.

| # | Check | Result | Evidence |
|---|---|---|---|
| 13 | Primary action | pass | The heading is still the first thing read. The way back is a quiet secondary link above it. |
| 14 | Empty space | pass | The link sits `--space-5` above the heading, and the titles keep their own `--space-2`. |
| 15 | RTL | pass | In Arabic the link sits at the start (right), with the arrow pointing right (`p31-1/back-link.png`, second shot). |
| 17 | States | pass | At 390 the top bar no longer wraps, so #274's workaround that hid the brand name on phones is removed. |
| 18 | Focus | pass | It is the same link, so its focus ring and tab order are unchanged: brand, language, theme, back, then the form. |

## Seven gates

| Gate | Score | Evidence |
|---|---|---|
| Enterprise quality | 9 | 114 of 114 auth shots pass. |
| Best practices | 9 | The link stays a real `<a>`, and the tab order now matches the reading order. |
| Performance | 9 | The CSS shrinks: one rule block (the phone workaround) is removed. |
| Security | 9 | No behaviour changes. |
| DRY | 9 | One `backAction` slot serves both screens. |
| Clean code | 9 | The workaround and its comment are gone, and the ADR-095 line is updated. |
| Shared components and design | 9 | It uses spacing tokens only. |
