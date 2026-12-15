# Design review: p30-2, sign-in and sign-up after the reference (ADR-095)

**Screens:** sign-in, sign-up (Take a demo), forgot-password, reset-password, verify-email, new-workspace.

**States:**
- default, focus and rtl on every screen;
- error on sign-in, sign-up and forgot-password, from real problem responses: a wrong password, `email_taken` and `rate_limited`;
- light and dark;
- 1440, 1280 and 390 wide.

**Shots:** `apps/studio/.shots/<screen>/`, with refreshed baselines: 114 shots, all passing.

**Motion:** `tests/motion-auth.spec.ts` (10 cases) writes `.motion/auth/`:
- the brand panel at eight moments (0 to 4200 ms) for both screens, LTR and RTL, light and dark;
- the meter at each band while a password is typed;
- a reduced-motion case that asserts no animation is running.

**Images:** `p30-2/pass1.png`, `pass2.png`, `panel-frames.png`, `meter.png` and `states.png`.

**Production note:** `/v1/auth/providers` returns `["google"]` in production, so Continue with Google is the first and only social button. The email form and, on sign-up, the meter appear because email and password sign-in is enabled on the API.

## Pass 1 (`pass1.png`)

| # | Check | Result | Evidence |
|---|---|---|---|
| 10 | Grid | fail | The floating card covered the third stat ("1 Errors"), so the dashboard read as two stats and a hole. |
| 15 | RTL | fail | The first motion frames showed the Arabic sign-up panel faint at every moment. A probe found the page itself was fine (opacity 1, every float-in finished): the element shot of the sticky panel captured a stale frame. The spec now clips a page shot to the panel's box. |
| 17 | States | fail | At 390 in Arabic, "العودة إلى تسجيل الدخول" wrapped onto two lines beside the logo. This was already on main. |

## Pass 2 (`pass2.png`, `panel-frames.png`, `meter.png`, `states.png`)

| # | Check | Result | Evidence |
|---|---|---|---|
| 1 | Accent | pass | Turquoise is the only accent: the panel, the primary button, links, the chart line, the agent tile icon, the answer bubble and the reading bar. |
| 2 | Decoration | pass | There is no gradient, glow, blur, photo or copied trademark. The integrations are plain text. The showcase is `aria-hidden`. |
| 3 | Status colour | pass | Status colours appear only in the error banners and the meter: error, then warning, accent and success. |
| 4 | Dark hierarchy | pass | In dark, the form sits on the dark surface, and the panel and its light cards are the same in both themes (`pass2.png`, top right). |
| 5 | Weights and sizes | pass | Tokens only, with no all-caps text. Numbers use tabular figures. |
| 6 | Sentence case | pass | "Take a demo", "Reading your website", "Connects with". |
| 7 | Truncation | pass | Stat captions and agent names ellipsize. The Arabic answer wraps inside its bubble. |
| 8 | Radii | pass | Cards use `--radius-xl` and `--radius-lg`. Bubbles have an `--radius-xs` tail corner. |
| 9 | Shadows | pass | Only the two floating cards (the dashboard card and the overlay) have `--shadow-modal`. The stats are hairline cards. |
| 10 | Grid | pass | The overlay now sits over the chart and the agents, and all three stats are readable (`pass2.png`). |
| 11 | Card grid vs list | pass | The stats are a three-column grid, and the agents are a list with dividers. |
| 12 | Icons | pass | Phosphor throughout. Google's mark is the supplied file. |
| 13 | Primary action | pass | Continue with Google comes first, and the email submit is the one filled button. |
| 14 | Empty space | pass | The form is centred in its column, and the panel content starts below the headline with even gaps. |
| 15 | RTL | pass | The panel mirrors, the chart is flipped, the overlay sits at the inline end, and the integrations read right to left (`panel-frames.png`, top row: every float-in arrives and the counter climbs 0 → 8 → 34 → 42). |
| 16 | Names and copy | pass | Every new string is in en and ar, in فصحى: "قراءة موقعك" and "صفحة مقروءة". |
| 17 | States | pass | At 390 the way back stays on one line and the mark stays (`states.png`). Error states are the real problem responses. |
| 18 | Focus | pass | Fields grow the halo on focus (the focus shots and `meter.png`). |
| 19 | Weakest element | pass | The overlay's position is fixed rather than tied to the chart. It holds at 1280 and 1440, and the panel is hidden below 900. Eyad may still have taste notes. |

## Seven gates

| Gate | Score | Evidence |
|---|---|---|
| Enterprise quality | 9 | 114 of 114 auth shots and 10 of 10 motion cases. The meter is checked at each band with its `aria-valuetext`. |
| Best practices | 9 | Buttons are drawn only for providers the API returns. The meter is `role="meter"` with a value text, and it never gates the form: the server's 8-to-128 rule is the only check. Reduced motion stops everything, asserted by a test. |
| Performance | 9 | The motion is CSS only, with no script, timer or image. The counter is an `@property` integer animated once. The loop that keeps running (the bob) animates only `translate`. Paint cost was not profiled. |
| Security | 9 | No new endpoint or field. The password is scored in the browser and never sent anywhere. The showcase is fixed copy, not user content. |
| DRY | 9 | The showcase reuses `chartGeometry` and the type-tile classes from ADR-092. The float-in is one keyframe for every card. |
| Clean code | 9 | Removed: `AuthScene.tsx`, about 40 scene and steps rules, `--auth-scene-loop`, and the `auth.scene.*`/`auth.steps.*` strings the scene alone used. |
| Shared components and design | 9 | `pnpm ui:contrast` passes. The showcase's pairs were checked by hand: ink on turquoise 10.23, the Live badge 5.59, captions 7.73 on white and 7.03 on neutral-100. |
