# Design review: p33-1-1, browser-safe contracts (ADR-102 §1)

**Request:** the Performance and DRY slice of the 2026-12-13 audit (both web apps at 6.7): take acorn and other server-only contracts code out of the Studio's and the Back Office's bundles, and prove it from the source maps.

**What changed:**
- `@wakeel/contracts/browser` (`packages/contracts/src/browser.ts`): every contracts module except `references` and `validate`, the acorn-based definition checks the api runs.
- `packages/contracts/package.json`: the `./browser` export and `"sideEffects": false` (no module registers anything at import; checked for `z.config` and global registry writes).
- 94 browser files switched to the new entry: `apps/studio/src`, `apps/back-office/src`, `apps/demo/src/client` and `packages/ui/src`.
- Biome `noRestrictedImports` refuses the root `@wakeel/contracts` in those folders outside test files, with a message naming the browser entry. Checked by hand: a probe file importing the root fails lint with that message; the same file importing `/browser` passes.

**Tests:** `packages/contracts/test/browser.test.ts`, 3/3:
- the browser entry's runtime exports equal the root's minus those of `references` and `validate`;
- a static walk of the browser entry's import graph reaches neither acorn nor any `node:` module, and zod is its only dependency;
- the same walk from the root does reach acorn, so the walk is shown to see what it is looking for.

## Measurements

`vite build` of `main` at 457f8860 and of this branch, sizes from `tools/bundle-budget.ts` (gzip at zlib's default level; first load = the entry and every chunk it imports statically, from Vite's manifest). Byte attribution from the production source maps.

| | Before | After |
|---|---:|---:|
| Studio first-load JS (gzip) | 331.8 KB (index 277.8 + Widgets 54.1) | 290.3 KB (index 113.6 + AppShell 122.6 + Widgets 54.1) |
| Back Office first-load JS (gzip) | 279.0 KB (one chunk) | 224.8 KB (one chunk) |
| acorn in the Studio entry (raw, source map) | 116.0 KB | 0 |
| acorn in the Back Office entry (raw, source map) | 116.0 KB | 0 |
| Any acorn source in any client chunk | yes | none (searched every `.js.map` in both `dist/assets`) |

`sideEffects: false` also let Rolldown split the Studio's shared code (zod, the router, the query client, icons) into one chunk the entry imports, which is why the Studio's entry chunk is now 114 KB while its first load is 290 KB. The first-load figure is the one that matters and the one the budget in p33-1-2 checks.

Still on the first screen, for p33-1-2: `motion` (47 KB gzip, through the shared `Dialog` and `Sheet`), the QR encoder (4 KB), the agency screen (3 KB), and the Back Office's twelve screens.

## Screens

Nothing visible changed. Studio shots (`pnpm studio:shots` on a private port) and Back Office shots (`pnpm back-office:shots`) were run against the existing baselines; results are in the PR description.

## Seven gates

## Contracts browser entry
- Scope: `packages/contracts` entries; every browser import of the contracts.
- What was changed: a browser entry, `sideEffects: false`, 94 import sites, a lint rule.
- Dead code removed: 116 KB of acorn from each web app's first load.
- Shared code/components improved: one rule for every browser bundle in the repository, enforced by lint rather than by memory.
- Functional fixes: none needed; no browser code called the removed functions (the Studio's `renameReference` is its own).
- Security checks: no change to what the browser can call or see; the api still runs every definition check with the root entry.
- Performance checks: the before/after table above, from production builds and source maps.
- Notes: a new contracts module must be listed in both entries; the parity test fails until it is.

| Metric | Score /10 | Evidence |
|---|---:|---|
| Enterprise Quality | 9 | A named, tested boundary between server-only and browser contracts code instead of relying on tree-shaking luck. |
| Best Practices | 9 | Package `exports` and `sideEffects` used as intended; lint enforces the boundary; the import-graph test fails if acorn comes back. |
| Performance | 9 | −41.5 KB gzip Studio first load, −54.2 KB gzip Back Office, measured. The remaining excess over the budget is addressed in p33-1-2. |
| Security | 9 | No auth or data-path change; definition validation stays on the server. |
| DRY | 9 | `browser.ts` is derived from `index.ts` and kept equal by test, not maintained by hand separately. |
| Clean Code | 9 | One file, one header comment saying what is excluded and why. |
| Shareable / Shared | 9 | Studio, Back Office, the demo client and `packages/ui` all use the same browser entry. |

Verdict: PASS for this step. The apps' Performance gate as a whole is not at 9 until p33-1-2's budget passes.
