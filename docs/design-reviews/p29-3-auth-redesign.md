# Design review: p29-3, sign-in and sign-up on the dashboard system (ADR-094)

**Screens:** sign-in, sign-up (Take a Demo), forgot-password, reset-password, verify-email, new-workspace.

**States:**
- default, focus and rtl on every screen;
- error on sign-in, sign-up and forgot-password, each triggered by a real problem response: wrong password, `email_taken` and `rate_limited`;
- light and dark;
- 1440, 1280 and 390 wide.

**Shots:** `apps/studio/.shots/<screen>/`, with refreshed baselines: 114 shots, all passing.

**Scene motion:** `pnpm studio:motion` runs `tests/motion-auth.spec.ts`. It writes `.motion/auth/<dir>-<theme>-<ms>.png` at seven points of the loop, in LTR and RTL, light and dark.

**Images:** `p29-3/pass1-photos.png`, `pass3-scene.png`, `scene-frames.png` and `states.png`.

## Pass 1: the photo version

| # | Check | Result | Evidence |
|---|---|---|---|
| 1 | Accent | pass | Turquoise appears on the brand panel (the one highlighted surface, as ADR-092 allows), the primary button and links. The orange call to action is gone. |
| 2 | Decoration | fail | Eyad rejected it: "the photos are bad, remove them and put an effect or animation there". The photos and proof badges read as stock decoration. |
| 7 | Truncation | fail | The shot mock returned no providers, so the Google button (production's only way in) was missing from every shot. |
| 14 | Empty space | fail | Under the photo and bullets, the turquoise panel ended in an empty block on sign-in. |
| 17 | States | fail | The sign-up and forgot-password error shots timed out (12 shots, the same on main): nothing triggered an error. |
| 19 | Weakest element | fail | The panel looked like a template, not the product. |

The other 13 checks passed: the form card, type, radii, RTL mirroring, and Google first with email second.

**Fixes made:**
- Photos, badges and bullets removed.
- `AuthScene` added: a working agent drawn from the Studio's parts, on one CSS loop.
- The mock returns `["google"]`, like production.
- The error shots submit and meet a real 409 or 429.

## Pass 2: the first scene

| # | Check | Result | Evidence |
|---|---|---|---|
| 10 | Grid and spacing | fail | The curved lines stretched with the stage and read as broken dashes. |
| 14 | Empty space | fail | The heading sat at the top, with a tall empty band above the scene. |

**Fixes made:**
- The lines are the Build canvas's step lines: one trunk and a branch to each part. The Knowledge branch draws itself when the agent searches.
- The panel content is centred as one group.
- The step cards are shorter (`--size-card-media`).

## Pass 3

| # | Check | Result | Evidence |
|---|---|---|---|
| 1 | Accent | pass | Turquoise is used for the panel, the primary button, links, the agent tile and the answer bubble. |
| 2 | Decoration | pass | There is no gradient, glow, blur or photo. The scene's lit Knowledge card is a ring on a floating card. The scene is `aria-hidden`. |
| 3 | Status colour | pass | Status colours appear only in the error banners (`email_taken`, `rate_limited`, a wrong password). |
| 4 | Dark hierarchy | pass | Dark keeps the hierarchy: a dark form card on a dark canvas, and the brand panel stays turquoise and the agent card stays ink in both themes (`pass3-scene.png`, lower row). |
| 5 | Weights and sizes | pass | Tokens only. No all-caps text. |
| 6 | Sentence case | pass | "Take a demo", "Answered from help_center", "Human handoff". |
| 7 | Truncation | pass | Node labels ellipsize. The Arabic answer wraps without clipping in the final frame (`scene-frames.png`). |
| 8 | Radii | pass | The card, panel and agent card use 18. Bubbles use 14, with a 4 px tail corner. |
| 9 | Shadows | pass | Shadows are only on floating elements: the scene's cards and the agent card. |
| 10 | Grid | pass | Step lines line up with the cards' centres. |
| 11 | Card grid vs list | pass | There is one form card and a three-step strip. |
| 12 | Icons | pass | Phosphor throughout. Google's mark is the supplied file. |
| 13 | Primary action | pass | Continue with Google comes first (the API returns only Google), and Sign in is the one filled button. |
| 14 | Empty space | pass | The panel content is centred as a group. |
| 15 | RTL | pass | The layout mirrors, the lines are flipped, and the answer reveals from the right (`wk-scene-reveal-rtl`). The question and answer are in فصحى. |
| 16 | Names and copy | pass | Every string is in en and ar. Errors come from `errors.ts`, with their fixes. |
| 17 | States | pass | All error states are real. Verify-email shows "This link no longer works". The phone layout drops the panel. |
| 18 | Focus | pass | The focus shots show the accent ring on the email field. |
| 19 | Weakest element | pass | None after pass 3. Eyad has the GIF and shots and may still have taste notes. |

## Seven gates

| Gate | Score | Evidence |
|---|---|---|
| Enterprise quality | 9 | 114 of 114 auth shots, across every screen, state, theme and width. This includes the 12 error shots that timed out on main. |
| Best practices | 9 | Buttons are drawn only for providers the API returns. Email and password stay because `emailAndPassword.enabled` is on and password accounts exist. With reduced motion the scene rests on its final frame. |
| Performance | 9 | The CSS-only animation uses no script and no timer. The 64 KB artwork (measured: 65 830 bytes) is no longer loaded, and its file is deleted. No image is loaded on the brand panel at all. Rendering cost of the loop was not profiled. |
| Security | 9 | No new endpoint and no new field. The scene's text is fixed copy, not user content. |
| DRY | 9 | Primary buttons use `buttonClasses` (the `wk-auth-cta` override is gone from seven screens). The scene reuses the Build canvas's step-line idea and the dashboard tokens. |
| Clean code | 9 | Removed: about 60 dead ADR-066 rules and their `:root` blocks, every `--auth-*` surface token, `HeroPrompt.tsx`, and the unused `auth.hero.prompt*` and `auth.signIn.social` strings. |
| Shared components and design | 9 | `AuthLayout` uses the dashboard's card radius, the accent and the ink. `pnpm ui:contrast` passes 76 of 76 pairs. |
