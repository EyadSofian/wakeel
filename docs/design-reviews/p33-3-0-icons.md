# Design review: p33-3-0, one icon set (ADR-104)

## Measured before and after

| Measure | Before (main 9b50e1d5) | After |
|---|---:|---:|
| Studio files importing Phosphor | 28 | 0 |
| Icon sets on one Studio screen | 2 (Phosphor pages, Lucide frame and widgets) | 1 (Lucide) |
| Icon weights in use | regular, bold, fill, duotone (25 bold, 35 duotone, 21 fill) | regular, stroke 1.75 |
| `@phosphor-icons/react` in Studio and `packages/ui` dependencies | yes | no |
| Studio first-load JS, gzip (`pnpm bundle:budget`) | see note | 168.7 KB of 190 |

Note: on main, Phosphor's shared module chunk (`Robot.es`, 70.6 KB gzip) was in the Studio's first load. Without it, the i18n PR stacked on this one fits the ADR-102 budget.

## What changed

- **Codemod.** Every Phosphor import in the Studio moved to its Lucide equivalent. The 98-name map is in the PR description. Agent appearance keys (`robot`, `headset`, …) are Wakeelk's own names, so stored agents need no migration.
- **Weights.** `weight` props are gone. The active rail item is marked by its accent tile and label, as in the Back Office, not by a duotone icon.
- **Shared defaults.** `IconDefaults` in `packages/ui` gives stroke 1.75 (design system §2.3); an icon's own `strokeWidth` still wins.
  - Phosphor icons used to size themselves to the text (1em). The Studio's base layer gives `svg.lucide` 1em, so an icon without a size class keeps its old size, while every utility class and component rule still wins.
- **Notices.** `THIRD_PARTY_NOTICES.md` drops Phosphor.

## Screenshot review

All 834 shots were re-shot with `--update-snapshots=all`. With `maxDiffPixelRatio` at 0.001, an icon-only change can fall under the threshold, so a passing comparison does not prove a shot is unchanged.

Shots opened and checked:
- `agent-build default-light-1440`: rail, canvas tabs, the tool strip, card tiles, the inspector header, model and instruction icons, and the test dock. One stroke weight and the same size in each context; no icon grew to Lucide's default 24 px.
- `agents-home-grace default-light-1440`: stat card tiles, the chart card, the plan usage card, the header actions and the rail.
- `rail-agents-collapsed ltr-dark`: the collapsed rail; every row's icon is at the same size and weight.

### Checklist (design system §8)

| # | Question | Result | Evidence |
|---|---|---|---|
| 1 | Accent use | Pass | Unchanged. |
| 2 | Decoration | Pass | Unchanged; glow is p33-3-3. |
| 3 | Status colour only for status | Pass | Warning and error icons keep their tone. |
| 4 | Dark hierarchy | Pass | `rail-agents-collapsed ltr-dark`. |
| 5 | Type | Pass | Unchanged. |
| 6 | Sentence case | Pass | Unchanged. |
| 7 | Clipping | Pass | No icon overflows its tile (agent-build, agents-home). |
| 8 | Radii | Pass | Unchanged. |
| 9 | Shadows | Pass | Unchanged. |
| 10 | Spacing | Pass | The 1em base rule keeps every unsized icon at its old size. |
| 11 | Card grids | Pass | Unchanged. |
| 12 | Icons | Pass | One set, stroke 1.75, regular weight only; the same size within each context. |
| 13 | Clarity | Pass | The active rail row reads from its tile, as in the Back Office. |
| 14 | Space | Pass | Unchanged. |
| 15 | RTL | Pass | Directional icons keep `wk-flip-rtl` (sign-out, arrows). |
| 16 | Copy | Pass | Unchanged. |
| 17 | States | Pass | Loading and error icons (spinner, alert) are Lucide's `LoaderCircle` and `CircleAlert`. |
| 18 | Focus | Pass | Unchanged. |
| 19 | Unconsidered | Pass (second pass) | First pass: unsized icons would have grown to 24 px. Fixed with the base-layer 1em rule. |

## Quality gates

## Studio icons
- **Scope:** every icon in the Studio.
- **What was changed:** Phosphor became Lucide; one stroke and one weight.
- **Dead code removed:** the `@phosphor-icons/react` dependency from the Studio and `packages/ui`; the weight switching in the rail and the view toggles.
- **Shared code/components improved:** `IconDefaults` in `packages/ui`. The Studio, `packages/ui` and the Back Office now share one set.
- **Functional fixes:** none; this is a visual change.
- **Security checks:** not applicable; the icon libraries' licences are MIT and ISC (`pnpm licences`).
- **Performance checks:** Phosphor's chunk leaves the Studio's first load; first-load JS is 168.7 KB gzip, under the 190 KB budget.
- **Notes:** the canvas-fit flake (agent-build shots that shift one pixel) is p33-3-4.

| Metric | Score /10 | Evidence |
|---|---:|---|
| Enterprise Quality | 9 | One consistent set on every screen; every shot re-shot and the busiest screens opened. |
| Best Practices | 9 | Design system §2.3 followed, with ADR-104 recording the change from ADR-080. |
| Performance | 9 | Phosphor's 70 KB gzip chunk is out of the first load (bundle budget). |
| Security | 9 | No new runtime surface; licences checked. |
| DRY | 9 | One icon library and one default, shared through `packages/ui`. |
| Clean Code | 9 | Weight logic deleted; imports are direct Lucide names. |
| Shareable / Shared | 9 | The Studio and the Back Office draw from the same set and stroke. |

Verdict: PASS. ADR-104 is proposed and is marked accepted when this merges, per Eyad's approval to the coordinating session.
