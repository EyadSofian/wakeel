# ADR-132 — The public home page: a coded film and full brand colours

Status: accepted (Eyad, 2026-12-24) · Date: 2026-12-24

## Context

The owner rejected the flat product window in the hero as weak. He sent a recording of the moving product picture he wants: close views of the interface, tilted in space, with light that runs along a card when it lands. He also said turquoise is used too much and that the brand's other colours must be used.

The design system does not allow this as written: docs/05 forbids gradients, glows and blur and allows one accent colour. Those rules were written for the Studio, a tool people use for hours. A public page has another job.

## Options

1. **Keep the rules on the public site.** The page stays flat, against direct feedback given more than once.
2. **Relax the rules everywhere.** This would undo ADR-080 and make the Studio noisy.
3. **A bounded exception for the marketing home page.** This ADR.

## Decision

Option 3, in `apps/marketing` only:

- **Light.** Soft light, edge fades, one glowing border and the light under a landing card are allowed inside the hero film. Tinted tops are allowed on the four big tiles of the feature wall. Nowhere else.
- **Colour.** Panels may be filled with turquoise, blue, orange or near-black, one colour each. Text on them keeps at least 4.5:1: near-black on turquoise and orange, white on blue and near-black.
- **Motion.** The film may loop, since it is the page's main picture. It has a pause button, stops when out of view, and stands still for readers who ask for reduced motion.
- **Build.** The film is page elements moved by one clock, not a video file: sharp at every size, in the reader's language, mirrored for Arabic.

The Studio and the Back Office do not change. No shared token changes.

## Consequences

- docs/05 points here from its list of what is never used and from its rule on looping animation.
- The film repeats some product wording. `claims.ts` stays the source, and a change there must be checked against `home-film.ts` and `home-everything.ts`.
