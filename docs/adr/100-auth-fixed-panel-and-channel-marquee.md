# ADR-100: The auth brand panel holds still, and the channels pass as marks

**Status:** proposed (request from Eyad, 2026-12-13, through the session running p32: "only the form side scrolls", and the channel banner becomes moving brand logos).
**Supersedes:** ADR-095 §"Brand panel", the "Connects with" bullet (names as text, "never as copied trademarks"), and ADR-095's layout of the panel (a sticky panel inside a page that scrolls).
**Amends:** design system §2.6, "no looping animation anywhere except …": the channel marquee on the auth brand panel is added to the list.
**Keeps:** everything else in ADR-095 and ADR-094; ADR-066 V8 (no panel under 900 px).

## Context

- **The whole page scrolled.** The panel was `position: sticky`, but as a grid item it stretched to the height of the form's row, so it had no room to stick and scrolled away with the form. On Take a demo at 1280 × 720 the headline left the screen as soon as you reached the password fields.
- **The channel strip was a row of words.** Eyad does not like it. It read as a list, not as "your customers are on these apps".

## Decision

### Layout (900 px and wider)

- **The page never scrolls.** `.wk-signin` is exactly the window's height and clips.
- **The form column is the one scroller.**
  - `overflow-y: auto`, with `overscroll-behavior: contain`, so a scroll that reaches the end does not bounce the page.
  - Its thin scrollbar (`wk-scroll`) sits on the form's own inner edge, which says what moves.
  - In Arabic the columns mirror and the scrollbar moves with them.
- **The panel holds still** at the window's height less its 12 px margin, in three bands:
  - the headline at the top;
  - the showcase, centred in the height that is left;
  - the channels at the foot.
- **Short windows.**
  - The headline and the channels never shrink.
  - If the showcase is taller than its band, it is cut at its foot (`justify-content: safe center`, `overflow: clip`), like a product shot that bleeds off a page.
  - At 700 px tall or less, the headline's second line is not shown, so the chart stays in view.
- **Order.** Focus order and reading order are unchanged: the form first, then the panel, as in the DOM. Keyboard scrolling works the usual way: focusing a field scrolls it into view, and Page Down and Space scroll the column once it has been clicked or tabbed into.

### Under 900 px

- **No change.** The panel is not rendered (ADR-066 V8), and the page scrolls as any page does.
- **Why the strip is not kept on top:**
  - on a 390 × 844 phone the form already fills the first screen;
  - anything placed above it pushes Continue with Google below the fold;
  - a moving strip above a form pulls the eye from the one task on the screen.
- The phone baselines are byte-identical to before.

### The channel marquee

- **Which channels.** Only channels that the public integrations directory (`apps/marketing/src/content/integrations.ts`) lists as connectable:
  - WhatsApp, Instagram, Messenger, Telegram, Website chat, Viber and Chatwoot;
  - a Wakeelk agent answers on these through an inbox or provider that calls the Bridge API; Chatwoot is the ready one;
  - Salla, Zid, Odoo and HubSpot are dropped from the strip, because they are systems the agent calls, not places where customers write;
  - Slack and Teams are left out because their only permissive marks use gradients.
- **Marks.**
  - simple-icons 16.39.0 path data, CC0, unchanged, verified against the upstream tag. These are the same files the public site ships, recorded in `THIRD_PARTY_NOTICES.md`.
  - Website chat has no brand mark (Wakeelk has no widget of its own), so it uses Phosphor's chat icon and its name is translated.
  - Each mark sits beside its brand name, written in Latin script in both languages.
- **One colour.**
  - The marks are drawn in the panel ink, not in their brand colours. Six brand colours on the orange panel clash (Instagram's pink, WhatsApp's green), would act as a second and a third accent, and make the strip compete with the form's one primary button.
  - One-colour marks on a brand panel is how customer-logo strips are drawn.
- **Motion.**
  - The row is drawn twice. The track slides one row's width per lap, `--auth-marquee-loop` (32 s, from `motion.ts` `marquee.loop`, mirrored and tested), at a linear pace of about 30 px per second.
  - The copy lands where the first row began, so the loop has no seam (a test checks the geometry).
  - It runs toward the inline start: leftward in English, rightward in Arabic.
- **Edges.** They fade out through `mask-image`, not through a gradient of colour painted over the panel. Nothing coloured is added, so this is not the decorative gradient that §2 forbids.
- **Pausing.**
  - The strip stops under the pointer and while focus is inside it.
  - A Pause button (`aria-pressed`) keeps it stopped. This meets WCAG 2.2.2: content that moves for more than 5 s can be paused.
- **Reduced motion.** Nothing moves. One row rests in place and wraps; the copy and the button are not shown.
- **Accessibility.**
  - The strip is a region named "Connects with", holding one list with a name per item.
  - The copy is `aria-hidden`. The marks are decorative beside their visible names.

## Consequences

- **Baselines.** Every desktop auth baseline changes (sign-in, sign-up, forgot-password, reset-password, verify-email, new-workspace). Sign-in and sign-up gain a `form-end` shot state, which scrolls the form column to its end and asserts that the page itself did not scroll.
- **Removed:** the `.wk-show__logos` styles and the `INTEGRATIONS` list.
- **Added:**
  - `ChannelMarquee`, `channels.ts` and `channel-marks.ts`;
  - `--auth-marquee-loop` and `marquee` in `motion.ts`;
  - two strings: "Website chat" and "Pause the logos".
- **Second loop.** The design system now allows a second decorative loop, the floating card's bob on the same panel being the first (ADR-095). Both are confined to the signed-out brand panel. Neither runs in the product.
