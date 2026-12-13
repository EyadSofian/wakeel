# Design review: p32-2, fixed auth panel and channel marquee (ADR-100)

**Request:** Eyad, 2026-12-13, through the session running p32.
1. Only the form side scrolls.
2. The channel banner becomes a moving strip of real brand logos.

**Screens:** sign-in, sign-up (Take a demo), forgot-password, reset-password, verify-email and new-workspace, which all share `AuthLayout`. Two-factor and accept-invite use the same layout but have no shot entry (they had none before; see the follow-ups).

**Shots:** `pnpm studio:shots` for the six screens: 126 of 126 pass, and every desktop baseline is refreshed.
- The 390 px baselines are byte-identical to before.
- Sign-in and sign-up gain a `form-end` state at all three sizes: 12 new baselines.

**Motion:** `pnpm studio:motion` with `motion-auth.spec.ts`, 16 of 16 passing. Frames are in `apps/studio/.motion/auth/`.

**Images:**
- `p32-2/desktop.png`:
  - sign-in at 1440 in light and in dark;
  - sign-up in Arabic, light, at 1280;
  - sign-up `form-end`, dark, at 1280.
- `p32-2/mobile.png`: sign-up in light and in Arabic dark, and sign-in, at 390.
- `p32-2/short-windows.png`:
  - sign-up at 1024 × 640 with reduced motion;
  - sign-in at 900 × 600 with motion.
- `p32-2/marquee-frames.png`: the strip at 0 s, 8 s and 31.96 s of a 32 s lap, in English (top three) and in Arabic (bottom three).

## Pass 1

| # | Check | Result | Evidence |
|---|---|---|---|
| 7 | Truncation, clipping, overlap | fail | At 1024 × 640 and 900 × 600, the showcase ran over the headline and the channel strip, because all three bands shrank and the stage overflowed both ways. **Fixed:** the headline and the strip no longer shrink; the stage uses `safe center` and clips its foot; under 700 px tall the headline's second line is hidden (`short-windows.png`). |
| 7 | Truncation, clipping, overlap | fail | With reduced motion, the static row did not wrap: "Website chat" was cut off at the panel's edge in the 1280 shots. **Fixed:** the row may shrink and wrap, so the seven channels sit in two lines (`desktop.png`). |
| 17 | States (motion as a state) | fail | The seam test compared the frame at 0 s with the frame at 32 s, which an infinite animation makes equal whatever the geometry. **Fixed:** the test now checks that the copy row starts exactly half the track's width from the first row. The 31.96 s frame sits one step before the 0 s frame (`marquee-frames.png`). |
| 14 | Empty space | fail | Before this change, the whole page scrolled: the panel was a stretched grid item, so `sticky` had no room to stick, and on Take a demo at 1280 × 720 the headline left the screen. **Fixed:** this is the task. |

## Pass 2

| # | Check | Result | Evidence |
|---|---|---|---|
| 1 | Accent use | pass | The turquoise accent is still only the primary button, the links and the focus rings. The strip uses the panel ink, not a colour (`desktop.png`). |
| 2 | Gradient, glow, blur | pass | The strip's edge fade is `mask-image`, which paints no colour. ADR-100 records this. No gradient fill or overlay was added. |
| 3 | Status colours | pass | None was added. The showcase's "Live" badge is unchanged. |
| 4 | Dark hierarchy | pass | The panel is the same orange in both themes (ADR-095). The form column keeps its dark surface and text tokens, and the strip reads the same in light and dark (`desktop.png`, top). |
| 5 | Weights and sizes | pass | The label is 13 px medium. The names are 16 px semibold, the same as the old strip. No all-caps and no letter-spacing. |
| 6 | Sentence case | pass | The new strings are "Website chat", "Pause the logos" and "Connects with" (kept). |
| 7 | Truncation, clipping, overlap | pass | No overlap at 1920 × 1080, 1440 × 900, 1280 × 720, 1024 × 640 or 900 × 600. On short windows, the showcase's foot is cut on purpose, above the strip (`short-windows.png`). |
| 8 | Radii | pass | The panel keeps `--radius-xl`. The Pause button is `--radius-full`, like the showcase chips. |
| 9 | Shadows | pass | No new shadow. The cards that float keep `--shadow-modal`. |
| 10 | 4 px grid | pass | Every value is a token: `--space-10` between channels, `--space-4` between a mark and its name, `--space-12` fade width, the panel's own `--space-9` inline padding. Motion is from `--auth-marquee-loop`. |
| 11 | Grid of cards | pass | The strip is a single list, not a row of cards. |
| 12 | Icon set | pass | The channel marks are the brands' own (simple-icons, CC0), all on one 24 px grid and drawn at `--size-icon-lg`. Website chat and Pause/Play come from Phosphor, the panel's existing icon set, all filled to match the solid marks. No emoji. |
| 13 | Selected and primary in one second | pass | The strip is quieter than the form: one colour, smaller than the headline, at the panel's foot, slow (about 30 px a second). The form's turquoise button stays the only primary action. |
| 14 | Empty space | pass | The headline sits at the top, the showcase is centred in the space left, and the strip is at the foot. At 1440 × 900 the space above and below the showcase is equal (`desktop.png`). |
| 15 | RTL | pass | The panel moves to the left and the form to the right. The strip's label and Pause button mirror. The row reads right to left and runs rightward (`marquee-frames.png`, bottom three; a test asserts the direction). Brand names stay Latin with `dir="ltr"`, and "دردشة الموقع" is Arabic. |
| 16 | Names and errors | pass | No new error. The sign-up error banner is in view in the error shot, because the form column scrolls to the submit button (`desktop.png`, bottom right shows the scrolled column). |
| 17 | States | pass | Covered: moving, paused (pointer, focus, button), reduced motion (static wrapped row, no copy, no button), Arabic, phone (no panel), short window. Each has a shot or a test in `motion-auth.spec.ts`. |
| 18 | Focus ring | pass | The Pause button has a 2 px ink outline on `:focus-visible`. Focus inside the strip also stops it (tested). The form's focus shots are unchanged. |
| 19 | Weakest element | pass | The weakest element is the hard cut at the foot of the showcase on windows 700 px tall or less. It is deliberate and ends 20 px above the strip. On common laptop sizes (1280 × 720 and up) the whole showcase is shown. |

## Decisions recorded

- **Mobile.** No strip and no panel under 900 px: the phone layout is unchanged and the page scrolls as before. ADR-100 gives the reason: anything above the form pushes Continue with Google below the fold.
- **One colour, not brand colours.** Six brand colours on the orange panel would act as extra accents, and Instagram's pink and WhatsApp's green clash with it. Ink marks read as one calm row and keep the form's button the only colour that asks for action.
- **Channels shown.** WhatsApp, Instagram, Messenger, Telegram, Website chat, Viber and Chatwoot: only channels the public integrations directory lists as connectable.
  - Slack and Teams are left out because their permissive marks use gradients.
  - Salla, Zid, Odoo and HubSpot are left out because they are systems the agent calls, not places where customers write.

## Seven gates

### Auth layout and channel marquee

- **Scope:**
  - `AuthLayout` and its brand panel, shared by every auth screen;
  - the new `ChannelMarquee`;
  - `packages/ui/src/auth.css`;
  - one motion token.
- **What changed:**
  - From 900 px, the page is fixed and only the form column scrolls.
  - The panel holds still in three bands.
  - The channel names became a looping strip of one-colour marks, which pauses on hover, on focus and from its button.
- **Dead code removed:**
  - the `INTEGRATIONS` list;
  - the `.wk-show__logos` styles (four rules);
  - the panel's `position: sticky` and its `inset` and `min-height`, which never worked.
- **Shared code:**
  - The marks are the same upstream paths the public site ships.
  - The timing is a `motion.ts` token mirrored in `tokens.css`, with a test.
  - The strip reuses the panel's `wk-show-in` entrance and stagger.
- **Functional fixes:** the panel no longer scrolls away; the showcase no longer overlaps on short windows.
- **Security checks:** no auth logic or data flow changed. The marks are static path data with no external fetch. Text renders through React, with no `dangerouslySetInnerHTML`.
- **Performance checks:**
  - The animation is one `translate` on one element per page, which is compositor-only, with no layout or paint per frame.
  - The marks are about 7.6 kB of path data before compression, in the auth chunk.
  - There is no new dependency, image or request.
- **Notes:**
  - ADR-100 is proposed.
  - Two-factor and accept-invite share the layout and get the change, but still have no shot entries.

| Metric | Score /10 | Evidence |
|---|---:|---|
| Enterprise Quality | 9 | Correct at every desktop height from 600 to 1080 and in both directions. The phone layout is byte-identical. Reduced motion is handled. Pausing meets WCAG 2.2.2. 126 shots and 16 motion and behaviour tests pass. |
| Best Practices | 9 | Semantic region and list, a decorative copy that is `aria-hidden`, a toggle with `aria-pressed`, and DOM order unchanged. Wheel, Page Down and Tab behaviour are tested. Motion comes from a token, and the change is recorded in an ADR. |
| Performance | 9 | One compositor-only animation, no new dependency or asset request, about 7.6 kB of inline path data. Measured by bundle inspection, not by a profiler run. |
| Security | 9 | No change to the auth flow, redirects or sessions. Static assets only. Brand names render as text. |
| DRY | 9 | One `Row` component renders both copies. The paths are generated from the site's existing simple-icons files and checked against upstream. The panel entrance is shared. |
| Clean Code | 9 | The old strip and the sticky rules are gone. Each new file has one job (marks, the row, the component). Comments say why. |
| Shareable / Shared | 9 | Tokens only (`tokens-only` lint passes). The marquee is styled in `packages/ui/src/auth.css` with the other auth styles. The channel row lives with the auth screens until another surface needs it. |

**Verdict: PASS.** What is left is listed under the follow-ups.

## Follow-ups (not in this PR)

- Add shot entries for two-factor and accept-invite. They share the layout and were never shot.
- If the public site's integrations change, `channels.ts` must follow it by hand. A test could read both lists.
