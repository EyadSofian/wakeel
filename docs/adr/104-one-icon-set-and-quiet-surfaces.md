# ADR-104: One icon set, and decoration only where ADR-082 allows it

**Status:** proposed (p33-3, 2026-12-13). Eyad approved both recommendations to the coordinating session; it is marked accepted when the PR merges.

**Changes:**
- ADR-080 §2 (Phosphor Icons for the Studio, with filled and duotone weights) is superseded: the Studio, `packages/ui` and the Back Office use Lucide, as design system §2.3 ("Icon set") already says.
- ADR-082 is kept, but applied strictly: decoration that ADR-082 does not allow is removed.

## Context

An audit of `main` at 457f8860 scored the Studio 6.7/10. Two findings concern this ADR.

**Two icon sets on one screen.**
- The Studio imports Phosphor in 28 files.
- `packages/ui` (the dashboard frame, tables, dialogs) and the Back Office import Lucide in 31 files.
- Every Studio page draws both: the frame and the shared widgets use Lucide, the pages use Phosphor.
- The two sets differ in stroke width, corner shape and optical size. Studio pages also mix Phosphor's regular, bold, fill and duotone weights (25 bold, 35 duotone, 21 fill).
- Design system §2.3 says: "Lucide, stroke 1.75, never filled, never mixed with another set". Checklist question 12 asks the same.

**Decoration outside ADR-082's uses.** ADR-082 allows exactly three kinds of decoration:
- glass on surfaces that float;
- a travelling light and a glow on work that is running now;
- one static halo behind a hero.

The Studio stylesheet has more than that:
- radial-gradient glows on resting panels (the knowledge drop, the vibe steps, the source cards, the stage chips);
- a glass blur on the minimap, which floats but already sits on its own opaque tile;
- a glow on the Build button of the create form whenever the form is valid, which is not running work.

## Options

1. **Phosphor everywhere.** Move `packages/ui` and the Back Office (31 files) to Phosphor, and rewrite design system §2.3. This keeps ADR-080's weights, but filled and duotone icons break §2.3's "never filled".
2. **Lucide everywhere (recommended).** Move the Studio's 28 Phosphor files to Lucide and drop the `@phosphor-icons/react` dependency.
   - The design system already documents Lucide.
   - The shared package and the Back Office already use it, so ADR-092's one-dashboard-system holds without touching them.
   - The active page is marked by the accent tile and the label weight, as in the Back Office, not by a filled icon.
3. **Keep both.** Rejected: checklist question 12 fails on every Studio screen.

For decoration:
- **A. Keep ADR-082 strictly (recommended).** Remove the resting glows and the glow on a valid button. Keep glass on floating surfaces and the light on running work.
- **B. Remove ADR-082 completely.** That reverses Eyad's ruling of 2026-12-11, so only he can choose it.

## Decision (proposed)

- **Option 2:** Lucide 1.72 at stroke 1.75, regular only, in the Studio, `packages/ui` and the Back Office.
  - Agent appearance keys (ADR-083) are Wakeelk's own names (`robot`, `headset`, …), so stored agents need no migration. Only the key-to-component map changes.
  - The marketing site already uses Lucide.
- **Option A:**
  - `packages/ui/src/glow.css` keeps `wk-processing`, `wk-processed`, `wk-glow` (on running work only) and `wk-glass-panel` (on floating surfaces only).
  - The Studio's resting `radial-gradient` glows become the flat surface they sit on.
  - The create form's Build button loses its glow.

## Consequences

- The Studio's shots change wherever an icon is drawn. They are re-shot in light, dark and RTL, and the review records the result.
- `@phosphor-icons/react` leaves the Studio and `packages/ui` dependencies. The Studio bundle drops one icon runtime.
- Checklist question 12 can pass on every screen.
