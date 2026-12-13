# Design review: p33-1-2, code-splitting and a bundle budget (ADR-102 §2)

**Request:** the Performance half of the 2026-12-13 audit: lazy-load every Back Office route and heavy dependencies, take the QR encoder and the agency screen off the Studio's first screen, look at the other heavy chunks, and add a budget that fails the build. Before and after numbers per chunk.

**What changed:**
- **Back Office:** all twelve screens are `lazyRouteComponent`s. The shell shows the shared loading card while a screen's chunk arrives, and fetches the other screens in idle time once the administrator is known. `useMe` moved to `api/session.ts` (re-exported from `queries.ts`, so no screen import changed): the shell imported it from `queries.ts`, which brought every screen's response schemas and zod onto the first screen.
- **Studio:**
  - the authentication screens (sign in, sign up, password recovery, verify email, new workspace, accept invite) and the security screen are lazy routes; the QR encoder loads with the security screen;
  - `useAgencies` moved to `api/queries.ts`, so the sidebar no longer imports the agency screen and Rolldown's `INEFFECTIVE_DYNAMIC_IMPORT` warning is gone.
- **Animation on demand:** every animated element is an `m` component inside a `MotionScope` (`@wakeel/ui`), a strict `LazyMotion` whose features (`domMax`) load once, the first time something animates. Eleven files: `Dialog`, `Sheet`, `PaletteFrame`, `TranscriptList`, `TypingIndicator`, `QuickReplies`, and the Studio's knowledge drop, add-knowledge list, ingest activity, vibe build and gallery. Three local variables named `m` (the motion tokens) became `tokens`. Biome now refuses importing `motion` from `motion/react` in app code.
- **Shared:** `useIdleCallback` (`@wakeel/ui`) replaces the Studio frame's hand-written idle preload and serves the Back Office shell too.
- **Budget:** `tools/bundle-budget.ts`, run by `pnpm check` as `pnpm bundle:budget`; listed in `CLAUDE.md` §5.

**Measured and rejected:** one `LazyMotion` at each app's root. It kept animation code lazy but still cost 11 KB gzip on the Back Office's first screen (`LazyMotion` and the motion core it imports), so the scope moved into the components that animate.

**Tests:**
- `tools/test/bundle-budget.test.ts`, 9/9: first-load closure (cycles, dynamic imports and their CSS left out, a manifest without one entry refused), budget messages, warning detection with colour codes, both apps covered.
- `packages/ui/test/motion-scope.test.ts`, 2/2: an `m` element renders inside a scope before features load; the feature bundle includes animation and layout.
- Biome probe by hand: `import { motion } from "motion/react"` in `apps/studio/src` fails lint with the ADR-102 message; `import { m }` passes.

## Measurements

`node tools/bundle-budget.ts`, gzip at zlib's default level. Before = `main` 457f8860.

| Studio | Before | After |
|---|---:|---:|
| First-load JS | **331.8 KB** | **181.7 KB** (−45%) |
| Entry chunk | 277.8 KB | 115.9 KB |
| Other first-load chunks | `Widgets` (motion) 54.1 | shared vendor chunk 60.5, jsx runtime and an icon 5.3 |
| Auth screens (anonymous visitors only) | in the entry | 25.3 KB chunk |
| `test-chat` (canvas: xyflow, d3) | 66.9 KB lazy | 67.0 KB lazy, unchanged: only Build and Test use it |
| motion | 54.1 KB on the first screen | 33.3 KB lazy (`motion-features`) |
| QR encoder (`uqr`) | first screen | in the 6.6 KB `SecurityScreen` chunk |
| CSS | 42.5 KB | 42.5 KB (the Studio-polish task removes the glass and glow styles) |

| Back Office | Before | After |
|---|---:|---:|
| First-load JS | **279.0 KB** (one chunk) | **124.5 KB** (−55%) |
| Largest lazy chunk | none (no splitting) | 33.3 KB (motion features) |
| Screens | all in the entry | 1.0–3.7 KB each, plus 29.4 KB of shared screen queries and schemas, 28.9 KB dialog |
| CSS | 31.7 KB | 31.7 KB |

What the Studio's first screen still holds (source-map attribution, gzip): React DOM 62.2, zod 25.4, TanStack Router 22.7, phosphor icons 16.0, message catalogues 11.8, TanStack Query 10.1, contracts error catalogue 5.3, the shell and sidebar about 15.

**Budgets set** (ADR-102 §2): Studio first load ≤ 190 KB, Back Office ≤ 135 KB, largest lazy chunk ≤ 80 KB, CSS ≤ 50 / 40 KB. The Back Office meets the 150 KB goal with room. The Studio does not, and the ADR says what is left (framework 124 KB, icons, catalogues) and the order it comes down in.

## Screens and motion

Studio and Back Office shots and the Studio motion review were run on private ports against the existing baselines; results in the PR description. Nothing is meant to look different: the auth screens and Back Office screens now arrive in a chunk of their own, and an animated element waits a few milliseconds for motion's features the first time.

## Seven gates

## Code-splitting and bundle budget
- Scope: Studio and Back Office routing and first load; `@wakeel/ui` animation; `tools/`.
- What was changed: lazy routes (12 Back Office, 7 Studio), `MotionScope` and `m` in 11 files, two hooks moved to break static chains, a shared idle hook, the budget tool.
- Dead code removed: the Studio frame's own idle-callback effect; the static `AgencyScreen` import.
- Shared code/components improved: `MotionScope` and `useIdleCallback` in `@wakeel/ui`, used by both apps.
- Functional fixes: none required; behaviour is unchanged.
- Security checks: no change to what is fetched or who may see it. The Back Office gate (`useMe`) is the same function in a new file; every screen's data still comes from server-checked routes.
- Performance checks: the tables above, from production builds and source maps; the budget runs in `pnpm check`.
- Notes: the Studio's first load is 181.7 KB against a 150 KB goal; see ADR-102 §2.

| Metric | Score /10 | Evidence |
|---|---:|---|
| Enterprise Quality | 9 | A budget in CI with a per-chunk report and a clear failure message; screens keep their loading state while a chunk arrives. |
| Best Practices | 9 | TanStack Router's `lazyRouteComponent` and motion's documented `LazyMotion` + `m` pattern (read from the installed 14.13 types); lint guards both rules. |
| Performance | Back Office 9, Studio 8 | Back Office −55% to 124.5 KB, under the goal. Studio −45% to 181.7 KB, still 31.7 KB over the 150 KB goal; most of that is framework and the icon set another task is replacing. |
| Security | 9 | No auth or data-path change; the admin gate is unchanged in behaviour. |
| DRY | 9 | One animation scope and one idle-preload hook for both apps instead of per-app copies. |
| Clean Code | 9 | Each move carries a one-paragraph reason at its new home; no re-export shims except `useMe`, kept so screens being edited in parallel do not conflict. |
| Shareable / Shared | 9 | The pattern (lazy route, `MotionScope`, idle preload) is the same in both apps. |

Verdict: Back Office PASS. Studio Performance is 8 and stays open until the icon unification lands and the budget is lowered.
