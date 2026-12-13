# Design review: p33-3-3, decoration only where ADR-082 allows it, gallery gated, Members and Arabic fixes

ADR-104 (accepted 2026-12-13) keeps ADR-082 but applies it strictly. Its allowed uses are:
- glass on surfaces that float;
- a light and a glow on work that is running now;
- one static halo behind a hero.

## Measured before and after

| Measure | Before (457f8860) | After |
|---|---:|---:|
| `radial-gradient` glows in Studio CSS | 6 | 3: the running step card, its drawing, and a source card while it is read |
| `backdrop-filter` blur in Studio CSS | 1 (minimap) | 0 |
| Glass and glow classes in Studio components | 13 (3 `wk-glass-panel`, 7 `wk-glow`, 3 `wk-glow-focus`) | 6 (1 `wk-glass-panel` on the floating activity pill, 5 `wk-glow` on running work) |
| Unused glow CSS | `.wk-glow-focus`, `.wk-glow-strong`, `--glow-shadow-strong` | removed |
| Review routes in a production build | `/__gallery`, `/__gallery/error` and the gallery chunk | none (checked by building with and without `VITE_STUDIO_REVIEW`) |
| Members table at 1280 | Joined and Remove cut off, in English and Arabic | every column visible in both |
| Arabic storage units | م.ب، غ.ب | ميغابايت، غيغابايت (`formatBytes`, Inspector file sizes) |

## What changed

- **Removed**, because none of these is running work or a floating surface:
  - the radial glows on the resting drop zone, the compact drop zone and the drop zone while dragging;
  - glass on the create card and the add-knowledge panel, both in the page flow;
  - the focus glows, since the search field has its own focus ring;
  - the glow on the create form's Build button whenever the form is valid;
  - the glass edge on the drawn file cards;
  - the blur on the minimap, which now sits on an opaque tile with the pop shadow because it floats.
- **Kept:**
  - the light and glow on the building step, the source being read, the agent answering and the graph node being run;
  - glass on the floating knowledge activity pill;
  - the create screen's hero halo.
- **Gallery.** `router.tsx` adds the review routes only when `import.meta.env.DEV` or `VITE_STUDIO_REVIEW === "true"`. Both are inlined by Vite, so a production build folds them away: its index chunk has no `__gallery` string and no gallery chunk. The screenshot config builds with the flag.
- **Members.**
  - The role select is `w-widget-min` (168 px) instead of a resource panel's 272 px; `--spacing-widget-min` exposes the existing token.
  - Name and email cap at the compact node width and truncate. A long email shows in full in its `title`.
- **Arabic direction.**
  - Removed: the stylesheet rule that gave each paragraph the direction of its first letter (`unicode-bidi: plaintext`). It was written when Studio copy was English only. Now that the copy is Arabic, it reversed Arabic sentences that open with a Latin word; for example "PDF وWord وExcel …" on the create screen read from the wrong end.
  - Kept: the start-edge alignment for user text (`dir="auto"`).
- **Arabic units.** `formatBytes` uses the long unit names for Arabic. A unit test covers English and Arabic.

## Screenshot review

835 shots on this branch. The first run without updating had 28 differences:
- `settings-members`: all 16 shots changed. The table fits; the before and after were compared at 1280 in English and Arabic.
- `agent-create rtl` (4): the flat card, the flat drop zone, and the format list now in the right Arabic order.
- `connection-deliveries rtl` (4): event names keep the start side and the sequence number gets its space ("#9 turn.completed").
- `agent-build*` (4): the canvas-fit flake (p33-3-4).
Subtler changes (minimap, drop zones, storage units) can pass the 0.1% comparator, so every baseline was then re-shot with `--update-snapshots=all`: 835 passed, 108 baselines changed.

### Checklist (design system §8)

| # | Question | Result | Evidence |
|---|---|---|---|
| 1 | Accent use | Pass | The drop zone uses the accent only on hover and while dragging (its border). |
| 2 | Decoration | Pass | Glow only on running work, glass only on the floating activity pill, one hero halo. |
| 3 | Status colour | Pass | Unchanged. |
| 4 | Dark hierarchy | Pass | The minimap's opaque tile holds in dark (`agent-build default-dark`). |
| 5 | Type | Pass | Unchanged. |
| 6 | Sentence case | Pass | Unchanged. |
| 7 | Clipping | Pass | `settings-members` at 1280: every column visible in both languages; long name and email truncate with the full value in `title`. |
| 8 | Radii | Pass | Unchanged. |
| 9 | Shadows | Pass | The minimap and the drawn file cards float, so they keep the pop shadow; nothing else gained one. |
| 10 | Spacing | Pass | Members columns follow the table's padding. |
| 11 | Card grids | Pass | Unchanged. |
| 12 | Icons | Pass | Unchanged (Lucide). |
| 13 | Clarity | Pass | The create form's primary button no longer pulses with a glow; it is the only filled button. |
| 14 | Space | Pass | No dead space added. |
| 15 | RTL | Pass | Arabic sentences that start with Latin words read correctly (`agent-create rtl`); units read ميغابايت/غيغابايت. |
| 16 | Copy | Pass | Unchanged. |
| 17 | States | Pass | Drop zone resting, hover and dragging states are still distinct (border and tint). |
| 18 | Focus | Pass | The fields' own focus ring (`.wk-search:focus-within`). |
| 19 | Unconsidered | Pass (second pass) | First pass: Remove was still cut at 1280 after narrowing the role select; fixed by capping name and email. |

## Quality gates

## Studio decoration, review routes, Members, Arabic direction
- **Scope:** Studio CSS and components that drew glass or glow; the router; Members; `formatBytes`; the RTL direction rule.
- **What was changed:** see above.
- **Dead code removed:**
  - `.wk-glow-focus` and `.wk-glow-strong` (`packages/ui/glow.css`);
  - `--glow-shadow-strong`;
  - the plaintext direction rule.
- **Shared code/components improved:**
  - `formatBytes` (`packages/ui`) reads naturally in Arabic for the Studio and the Back Office;
  - `w-widget-min` is available to both apps.
- **Functional fixes:**
  - the Members table fits at 1280;
  - Arabic sentences that start with a Latin word read the right way.
- **Security checks:** the component gallery and the error-preview route are no longer reachable in production. They had no data access, but they were an undocumented surface.
- **Performance checks:** the production build no longer emits or references the gallery chunk; one fewer blur means one fewer compositing layer on the canvas.
- **Notes:** the canvas-fit flake is p33-3-4.

| Metric | Score /10 | Evidence |
|---|---:|---|
| Enterprise Quality | 9 | No review routes in production (build check); Members fits at both widths; correct Arabic layout and units. |
| Best Practices | 9 | ADR-104 and ADR-082 followed to the letter; the build-time flag is constant-folded. |
| Performance | 9 | Gallery chunk gone from production; the minimap blur is gone. |
| Security | 9 | The undocumented review surface is removed from production. |
| DRY | 9 | One focus style (the field's own); `formatBytes` shared. |
| Clean Code | 9 | Dead glow CSS and a stale direction rule removed. |
| Shareable / Shared | 9 | `formatBytes` and the width utility live in `packages/ui`. |
