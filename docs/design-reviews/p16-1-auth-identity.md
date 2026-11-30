# Design review — p16-1 authentication shell (ADR-066, WP1–WP3)

Branch `p16-1-auth-identity`, base `3c9f129b`. Screens reviewed: `/sign-in`, `/sign-up`.
Captured from a real browser against the Vite dev server at 127.0.0.1:5181, reduced motion on,
`deviceScaleFactor: 1`.

Combinations captured: light/dark × English/Arabic at 1440×900; light English at 1024×768,
414×896, 320×640; dark Arabic at 414×896; sign-up light English and dark Arabic at 1440×900.

Evidence that is measured rather than eyeballed is marked **measured**.

## Checklist

| # | Question | Verdict | Evidence |
|---|---|---|---|
| 1 | Does every colour come from a token? | pass | `node tools/lint-rules/tokens-only.ts` exits clean. The auth colour tokens were moved into `tokens.css` after the rule flagged them in `auth.css`; only `tokens.css` defines colour. |
| 2 | Any gradient, glow or blur used as decoration? | pass, with one declared exception | One gradient: `--auth-brand-scrim`, a legibility scrim over the brand artwork. It exists so the brand copy meets contrast, and check 11 shows it is load-bearing. No glow, no backdrop blur, no nested elevation. |
| 3 | One primary action per view? | pass | Sign in / Create account is the only accent fill. The language select and theme toggle are bordered neutral controls. |
| 4 | Is the type scale respected? | pass with a documented addition | Body, label and help text use the shared scale. The shell adds `--auth-font-size-display` (38px) and `--auth-font-size-hero` (32px) because the shared scale stops at 24px and the approved composition is larger than any in-product screen. Recorded in ADR-066. |
| 5 | Is spacing on the 4px grid? | pass | All spacing is `--space-*`; no arbitrary pixel values. Verified by the tokens-only rule's `arbitrary-value` check. |
| 6 | Shadows only on things that float? | pass | One shadow, `--auth-shell-shadow`, on the shell, which floats above the page artwork. Nothing else carries one. |
| 7 | Does the dark theme differ by more than inversion? | pass | Surface, border, shadow and scrim are separately authored in all three theme selectors. The artwork is never inverted or hue-rotated; only the page copy's saturation changes (0.55 → 0.5). |
| 8 | Are light and dark both complete? | pass | All 10 captures render fully in both themes; no unstyled or missing element in either. |
| 9 | Is the RTL state correct? | pass | At `dir="rtl"` the whole shell mirrors: the brand panel moves to the start (right) side, controls and the form mirror, logical properties carry it. **measured**: `document.dir=rtl`, `lang=ar`. |
| 10 | Is Arabic typography right? | pass | Arabic renders in IBM Plex Sans Arabic via the existing `unicode-range` font stack. The bilingual brand lockup carries explicit `lang`/`dir` on each line. |
| 11 | Does text over imagery meet contrast? | pass | **measured**: 48 measurements (3 viewports × 4 theme/locale combos × 4 elements), comparing the composited ink against every background pixel actually rendered behind each text box. Worst case 5.71:1 against a 4.5:1 requirement; large text worst case 5.99:1 against 3:1. Method: hide the text, re-screenshot its exact box, composite the ink's alpha per pixel. |
| 12 | Is there a visible focus indicator on every interactive element? | pass | **measured**: all 7 tab stops in both locales report a non-`none` outline or box-shadow. |
| 13 | Does every control have an accessible name? | pass | **measured**: both icon-only controls expose `aria-label` ("Switch to dark theme", "Show password" and their Arabic equivalents). Both inputs have a real `<label for>`. |
| 14 | Is the heading structure correct? | pass | **measured**: exactly one `<h1>` per screen; the brand headline is `<h2>`. |
| 15 | Do form fields carry the right autofill hints? | pass | **measured**: `email` / `current-password` on sign in, `name` / `email` / `new-password` on sign up. |
| 16 | Is there horizontal overflow at any width? | pass | **measured**: `scrollWidth <= innerWidth` at 1440, 1024, 414 and 320. |
| 17 | Are the empty, loading and error states present? | **partial — see below** | Loading is present (buttons disable and swap to "Signing in…"). Error is present (`ProblemBanner` plus per-field errors), inherited unchanged. Empty does not apply to a sign-in form. Error and loading have not yet been screenshotted. |
| 18 | Are motion values from tokens only? | pass | No animation is written in the auth components. Transitions come from existing primitives, which read `--duration-*` / `--ease-out`. |
| 19 | Any console error or warning? | pass | **measured**: zero console errors and zero page errors across all 10 captures. |

**Fails: 0. Partial: 1 (#17, error and loading states not yet captured).**

## Differences from the approved reference, stated plainly

These are real differences, not matters of taste. None is hidden.

1. **Four controls in the reference are absent**: the Google button, the Apple button, "Forgot password?" and "Remember me". None of their subsystems exists yet (ADR-066 B3, B4). The brief forbids a button that silently fails and forbids a dead control, so they are not drawn until they work. They arrive in WP4 and WP5.
2. **The logo is a PNG, not the SVG the acceptance gate names.** There is still no vector master in the repository. What ships is `wakeelk-mark-320.png`, a re-encode of the approved master at display resolution: 435 KB → 43.7 KB, same artwork, no redraw. The master is untouched. The vector remains an outstanding brand-asset request.
3. **The left panel is calmer than the reference.** The reference has a dramatic turquoise-and-orange curve filling the panel. A wide window crops in to 150% so the flowing curve falls inside the panel rather than the flat corner of the artwork, but it is still quieter than the reference, which was composited by hand rather than produced by a viewport crop.
4. **In Arabic the brand panel samples the warm side of the artwork.** The panel sits at the start edge, which in RTL is the right of the viewport, and the artwork's right side is the orange region. Both layers still agree, so continuity holds and contrast passes, but the Arabic screen reads warmer than the English one. Mirroring the artwork for RTL would need a second asset; worth a decision.
5. **The primary button is a flat accent fill, not the reference's gradient**, per ADR-054 and design system §1.

## How continuity is achieved

One artwork, `wakeelk-auth-artwork.webp` (66 KB), declared twice: once on `.wk-auth-backdrop` and once on `.wk-auth-brand` with `background-attachment: fixed`. Both resolve position and size against the viewport, so the panel is a window onto the page's own layer and the seam at the panel edge is invisible. There is no second asset and nothing to recompute on resize.

The first attempt used a `position: fixed` element inside the panel and failed: `overflow: hidden` does not clip fixed descendants, so the panel's layer covered the whole page. That is recorded here because the failure is the reason for the current approach, and the note at the top of `auth.css` warns against reintroducing it.

On viewports below 921px the panel falls back to `background-attachment: scroll` and `cover`, because iOS Safari ignores fixed attachment and the single-column layout has no seam to preserve.

## Not yet reviewed

- Error and loading states have not been screenshotted (#17).
- `/new` and `/invite/$token` render on the shared shell and typecheck, but have not been captured.
- No baselines were committed; `pnpm studio:shots` covers `sign-in` through its own fixture harness and has not been re-run or re-baselined for this change.
- Motion review (`pnpm studio:motion`) not run: this change introduces no animation.
