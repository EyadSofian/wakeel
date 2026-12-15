# ADR-094: Sign-in and sign-up on the dashboard system

**Status:** accepted (Eyad, 2026-12-13: "Approve ADR-094"). Its layout and brand panel are superseded by ADR-095; "The way in" still holds.
**Owner input:**
- On 2026-12-13 Eyad asked for sign-in and sign-up to be redesigned in Wakeelk's design system, and sent three inspirations: a split layout with a brand panel, a photo with floating proof badges, value bullets, an onboarding steps strip, and one clean form card.
- On the first version (with photos), he said: "the photos are bad, remove them and put an effect or animation there".

His site rules (2026-12-11) also apply: bold solid turquoise, no glass, no see-through grids, nothing that reads as AI-made.

**Supersedes:** the visual parts of ADR-066:
- the artwork backdrop and its gradient scrim (`--auth-brand-scrim`);
- the floating split shell;
- the orange call to action (`--auth-cta-*`, ADR-066 E3);
- the prompt box on the brand panel (`HeroPrompt`).

**Keeps:**
- ADR-066's behaviour: redirects, notices, the language and theme controls, and the phone layout without the brand panel;
- ADR-078 §9: Take a Demo, a 48-hour trial, Google first;
- the provider rule: a button is drawn only for a provider `GET /v1/auth/providers` returns.

## Context

Since ADR-092, the Studio is a dashboard: a dark labelled column, the canvas, white cards and a single turquoise accent. Sign-in is the one screen still on the older look: an abstract teal and orange artwork behind a floating card, a gradient scrim, and an orange sign-in button.

**What exists, and what each screen has to offer:**
- **Google.** In production, `GET /v1/auth/providers` returns `["google"]`, so Google is the only provider.
- **Email and password.** better-auth has them enabled (`emailAndPassword.enabled: true`), and existing password accounts sign in with them.
- **Recovery.** Reset, verify and two-factor screens exist.
- **Take a Demo.** It explains the 48-hour trial before anything is asked for.

## Options

**A. Restyle ADR-066 in place:** keep the artwork and change the button colour. Rejected: the artwork and the gradient scrim are what Eyad's rules now exclude.

**B. Copy an inspiration.** Rejected: it brings purple, blurred gradient blobs and invented proof ("4.8 Google rating").

**C. A split screen built from ADR-092 parts, with a photo (tried first).** The form is a white card, and the turquoise panel holds an approved photo with proof badges. Eyad rejected the photos on 2026-12-13.

**D. The same split, with a working agent animated on the panel (recommended).** The form is a white card on the canvas. The panel is solid turquoise, with the heading, a short loop of the product at work, and a steps strip on sign-up.

## Decision

Option D.

### Layout

- **Start side:** the form column.
  - A top row with the logo, the language control and the theme control.
  - Under it, one white card (`--radius-xl`, hairline border): the heading, one line of context, then the way in.
- **End side:** the brand panel.
  - A rounded card (`--radius-xl`) inset from the page edge, full height, solid `--accent` with `--text-on-accent` ink.
  - No backdrop image, no gradient, no blur.
- **Phones:** under 900 px the brand panel is hidden, as in ADR-066.

### The way in

- **Social buttons first:** one per provider the API returns (Google in production), as full-width secondary buttons with the provider's mark.
- **Then email:** "or with email" and the email and password form. The form exists because password accounts exist and the API accepts it. No field is added that has no working path.
- **The primary button** is the standard turquoise primary (`buttonClasses("primary")`). There is no orange.

### Brand panel content

- **Text:** the heading and one line, from the existing approved copy.
- **The agent scene (`AuthScene`):** a working agent drawn from the Studio's own parts.
  - A dark agent card in both themes, like the Studio's column, with a Live badge.
  - Three white part cards: Knowledge, Orders (a table) and Human handoff. They are joined by the Build canvas's step lines: one trunk from the agent and one branch to each part.
- **The loop, on one CSS timeline (`--auth-scene-loop`, 10 s, no script):**
  1. A customer's question arrives, and the agent types.
  2. The line to Knowledge draws, and its card lights and lifts.
  3. The answer streams in (a clip reveal in reading direction, mirrored in RTL).
  4. "Answered from help_center" appears under it.
  5. Everything fades out, and the loop starts again.
  - The conversation is illustrative and shows no figure the product did not produce.
- **Reduced motion:** the scene rests on its last frame (the answer and its source). It is `aria-hidden`, because the page says everything it shows in words.
- **On sign-up,** a steps strip of three cards, matching the real onboarding:
  1. Create your account (the current step, as a white card)
  2. Add your website and files
  3. Test your agent
- **What the panel no longer has:** photos, badges and bullet lists.

### Tokens

**Removed:** every ADR-066 auth token: the veil, the scrim, the CTA, the prompt, the shell shadow, the brand ink and the form surface. Also removed: the artwork file and its `:root` blocks in `auth.css`.

**Added:**
- `--size-auth-form`, the form card width (440 px);
- `--auth-scene-loop`, one loop of the scene (10 s).

### States and checks

Every auth screen keeps or gains these states: default, focus, error (from a real error response, including sign-up and forgot-password, whose error shots timed out on main), rtl, and light and dark.

The ADR-092 review style applies: the 19 questions and the 7 gates.

## Consequences

- One look from the first screen to the dashboard.
- The orange call to action goes, with the ADR-066 E3 contrast workaround tokens, and the artwork file is deleted.
- `HeroPrompt` and its styles are deleted, along with about 60 dead ADR-066 rules.
- Every auth baseline changes.
