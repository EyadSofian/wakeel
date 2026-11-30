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

---

# Batch A — owner's visual refinements (VR-01 … VR-08, confirm password)

Re-verified in a real browser after every change. Same method as above.

| Item | Done | Evidence |
|---|---|---|
| VR-01 reduce backdrop fade | yes | Page veil alpha 0.9 → 0.55 light, 0.9 → 0.52 dark. The artwork now reads clearly around the shell in both themes. |
| VR-02 remove outer border | yes | The 1px border is gone. The shell's edge is now surface contrast plus a two-part shadow: a 1px ambient ring at 0.1 alpha light / 0.5 dark, then the soft lift. Not an equally visible outline. |
| VR-03 align language and theme controls | yes | Both are `--size-control-lg` (40px) with the same hairline border and `--radius-sm`. The mismatch was real: the switcher was 40px and the toggle 32px. `ThemeToggle` gained an opt-in `size`, so the dashboard shell is unchanged. |
| VR-04 global dropdown | yes | `packages/ui/src/components/Dropdown.tsx` on Radix Select, with `dropdown.css` for its state styling. **measured**: role=combobox with an accessible name, opens on Enter, `aria-expanded` correct, options exposed as `role=option`, selected option marked, Escape closes, focus returns to the trigger, and a keyboard-only selection changes the locale and the document direction — in both locales. |
| VR-05 input interactions | yes | Autofill is repainted for both themes (Chrome ignores `background-color` on autofilled fields). Read-only is distinct from disabled. Border width is a constant 1px in every state. **measured**: an invalid form does not reflow — form width 380px before and after a failed submit. |
| VR-06 orange CTA | yes, with a correction | See the table below. |
| VR-07 Arabic brand composition | yes | The copy block is centred in a flexible row rather than pinned to the panel floor, so the gap no longer depends on how many lines the copy wraps to. This was the cause: Arabic wraps shorter than English and opened a hole. |
| VR-08 copy rewrite | yes | New wording below. |
| VR-09 preserve logo | yes | Unchanged from WP2: the approved master re-encoded at display size, never redrawn. Still no SVG master. |
| VR-10 social buttons | not yet | Still absent by design; Batch C. |
| Confirm password | yes | Added with `autocomplete="new-password"`, its own reveal control, and EN/AR copy. Validation is a pure module with 38 tests. The confirmation never leaves the browser. |

## VR-06 — the orange CTA, measured

| Option | Ratio | AA for button text (4.5:1) |
|---|---|---|
| Turquoise `#2BCFCE` + near-black ink (previous) | 9.20:1 | pass |
| **Brand orange `#EC4D25` + white ink** | **3.71:1** | **fails** |
| Brand orange `#EC4D25` + near-black ink | 4.76:1 | pass |
| **Derived orange, 80% brand + near-black → `#C04323` + white ink (chosen)** | **5.24:1 measured in the browser** | **pass** |
| The same on hover | 6.49:1 | pass |

The headline result is that brand orange at full strength **cannot carry white button text** — 3.71:1 against a 4.5:1 requirement. Darkening the surface until white passes keeps the conventional white-on-orange reading of a primary action. Brand orange itself is unchanged and still appears in the artwork and the rule under each heading.

Scoped to the auth routes through `.wk-auth-cta`; ADR-054 keeps turquoise as the product's action colour everywhere else. Reverting is one token.

## VR-08 — final copy for review

| | English | Arabic |
|---|---|---|
| Headline | Your agents. Your workflows. Your way. | وكلاؤك. سير عملك. بطريقتك. |
| Support | Build, test and run them on your own data, in Arabic and English. | أنشئها واختبرها وشغّلها على بياناتك، بالعربية والإنجليزية. |

The headline is the owner's candidate, kept. The supporting line is not: the candidate ("Build agents that understand your business and work the way your team does") restated "your way" from the headline and used "your" three more times. The replacement names things the product actually does — build, test, run, on your own data, in both languages — so it is checkable rather than atmospheric. The Arabic is the same sentence written in Arabic, not a translation of the English word order, and the headline keeps the English triplet rhythm, which the candidate's "تحكّمك الكامل" broke.

## A regression this pass caught

Moving the copy block up for VR-07 put the supporting line over the bright turquoise curve, and contrast fell to **3.77:1 light EN and 3.95:1 light AR** — below AA. It would not have been visible by eye. The scrim was reshaped from three stops to four so it covers the band the copy now occupies, and the muted ink went from 0.86 to 0.95 alpha. All 48 measurements pass again, worst case 5.34:1.

This is the argument for measuring rather than looking: the change that caused it was a layout improvement with no colour edit in it.

## Open question for the owner

The primary action is now orange while links ("Create an account") remain turquoise, so the screen carries two accents, which design system §1 normally forbids. Both readings are defensible — a link is not decoration — but it is a deliberate choice and worth confirming. Making auth links the same derived orange also passes contrast (5.16:1 on the panel).

---

# Final pass — E1 to E10, and the one request that cannot be met as stated

| Item | Result |
|---|---|
| E1 card position | Centred, via `align-content: safe center`. **measured**: equal gaps above and below at 1440×900, 1440×768 and 768×1024. Plain `center` would have centred the overflow too and put the top of a tall form above the scroll origin; `safe` falls back to the start edge only when it genuinely does not fit. Nothing is pinned to the top to dodge a scrollbar. |
| E2 signup scrolling | **measured**: zero page scroll at 1440×768 and 1440×900, EN and AR, light and dark, with the four-field form. |
| E3 CTA | See below — the request as stated is impossible, and here is the closest thing that is not. |
| E4 dropdown | The 180px floor is gone. The menu is now `min-width: trigger`, capped by the available width, with tighter rows and padding. A two-item language menu is no longer as wide as a form field. |
| E5 icons | Globe redrawn in the project's own 24-unit family — one circle, one equator, two meridians, same 1.65 stroke and rounded joins as the rest. No Lucide import on these controls. |
| E6 borderless controls | Both borderless, both 40px, hover and focus intact. |
| E7 backdrop | Veil down again to 0.22 light / 0.20 dark, from 0.9 originally. The artwork reads as artwork. |
| E8 mobile | One card over full-screen artwork, mark and controls sharing the top row. **measured** at 320, 375, 390, 414, 768: no horizontal overflow, no unexpected scroll. |
| E9 favicon | Square 32/180/512 resampled from the approved master; the old one was 64×38, which is why browsers letterboxed it. |
| E10 consistency | Sign in, sign up, forgot, reset, verify, invitation, new workspace and the two-factor challenge all render on the same shell, both themes, both languages. |

All 48 brand-text contrast measurements still pass after the colour changes, worst case 4.49:1 against a 3:1 requirement for large text.

## E3 — the lighter orange with white text

The request was a **lighter** orange with **white** text meeting **4.5:1**. Those three cannot hold together, and it is worth seeing why rather than taking my word for it:

| Surface | Contrast with white |
|---|---|
| `#EC4D25` brand | 3.71:1 |
| brand + 5% white | 3.52:1 |
| brand + 10% white | 3.32:1 |
| brand + 20% white | 2.93:1 |

Lightening an orange moves it **towards** white, so every lighter shade is worse. There is no lighter orange that carries white text; the direction of the fix is the opposite of the direction asked for.

What is shipped is the answer to the question underneath it — *the lightest orange that carries white text at full AA*:

| | Value | Measured |
|---|---|---|
| Rest | `#CD4624` (brand at 86%) | **4.67:1** |
| Hover | `#C04323` | **5.16:1** |

That is visibly lighter than the `#C04323` of the previous pass, which is what the complaint was about, and it keeps the white text that was asked for. Brand `#EC4D25` itself is untouched and still appears in the artwork and in the rule under every heading.

Two alternatives, if this is still not light enough:

1. **Brand `#EC4D25` with near-black text — 4.76:1.** The brightest possible orange, fully compliant, but the label is dark rather than white.
2. **Brand `#EC4D25` with white text at 19px/700.** At that size WCAG treats it as large text, where the bar is 3:1 and 3.71:1 passes. Compliant, but it leans on the large-text exemption for a primary control, and the label becomes noticeably bigger than everything around it.

I have shipped the version that needs no caveat. Say the word and either alternative is one token.

---

# Release pass — the `conversations` baseline, settled

Not updated, and now proven not to be ours.

`tests/conversations.spec.ts` fails with **71,528 differing pixels**. Checking out `6d31da55` — the inherited ADR-065 dashboard work, before the first auth commit — and running the same spec gives **71,528 differing pixels**. The same number to the pixel.

That is the proof: the difference predates every auth change, and nothing in this branch moves that screen by a single pixel. The cause is the ADR-065 commit changing `fonts.css` to self-hosted Plus Jakarta Sans and regenerating only the 28 `home-*` baselines, leaving every other screenshot stale against the new typography.

It is left failing on purpose. Regenerating it here would sign off someone else's unreviewed visual change under this task's name, and the design review process exists to stop exactly that. It belongs to whoever finishes ADR-065, along with the other stale baselines.

# Release pass — full screen sweep

42 screenshots: seven screens (sign in, sign up, forgot, reset, verify, new workspace, invitation) across light and dark, English and Arabic, desktop and mobile.

**measured** on every one: no horizontal overflow, no unexpected page scroll, the shell centred within 4px top to bottom on desktop, the document direction matching the locale, a heading present, and no console errors. The two session-gated screens were captured with a mocked session, since they redirect without one.
