# Design review: p30-1, the gliding notch

## Column notch (ADR-092 §1), in Studio and Back Office

**Scope:** `FrameNav` in `packages/ui`, which both the Studio and the Back Office render. The request (Eyad, 2026-12-13): moving between rows, the white tab must glide from the old row to the new one, "perfect 100%".

**What was changed:**
- **One notch element.** Before, each current row drew its own canvas tab and concave corners (`::before` / `::after`), so the notch vanished on the old row and appeared on the new one. Now `FrameNav` renders one `span.wk-frame-notch` under the rows, and its two corners are that element's own pseudo-elements, so they travel with it.
- **`useGlidingNotch`** places the notch on the current row (`aria-current="page"` or `data-status="active"`), measured against the column.
  - When the current row changes, it moves on `--motion-drawer` (the CSS mirror of `motion.ts` `build.drawer`, bounce 0) with `--ease-out`.
  - When the same row only shifts (first paint, collapse or expand, a group appearing, a resize), it moves at once, so it never glides in from a stale place.
  - Between two routes, with no current row, it holds its place.
  - With reduced motion it always jumps (`transition: none`).
- **Current rows** keep their colour and reach to the content edge, but draw no background or corners of their own.

**Dead code removed:**
- the per-row notch rules: four pseudo-element rules and two RTL overrides on `.wk-frame-item[aria-current]` / `[data-status]`, which are replaced, not duplicated.

**Shared code and components improved:**
- the notch lives once in `packages/ui` and is used unchanged by both apps;
- `useGlidingNotch` is exported for any future column.

**Functional fixes found by the new spec while building:**
- In collapsed mode, groups after the first are `position: relative` (they draw their divider), so `offsetTop` measured rows from their group and misplaced the notch by 72 px. The position is now measured against the column (`getBoundingClientRect` plus the column's scroll).
- Placing the notch one animation frame after a change made it trail its row by 3–5 frames while the column collapsed. Both observers now place it in the same frame (a resize observer runs after layout and before paint). Trailing frames went from 3–5 to 0.

**Security checks:**
- No data, request, permission or input is involved.
- The only DOM write is one CSS custom property on a decorative, `aria-hidden` element.

**Performance checks:**
- The motion is a single compositor-friendly `translate` transition, with no script animation and no library added.
- Per change, one `getBoundingClientRect` pair runs inside a `MutationObserver` (attributes on the rows only) and a `ResizeObserver` (the rows and their groups).
- There are no React re-renders: the hook writes to the element directly.

## Evidence

**`apps/studio/tests/motion-notch.spec.ts`** (Playwright on the production build) covers 16 cases:
- normal and reduced motion;
- LTR and RTL;
- light and dark;
- expanded and collapsed.

**Every frame is recorded while moving Team → Settings, and the spec checks each one:**
- exactly one notch;
- never hidden;
- moving one way only, never past either row;
- landing on the new row within 0.5 px;
- at least 5 frames between the rows with normal motion, and 0 with reduced motion.

**First load:** for 30 frames, the notch is on its row from the first visible frame.

**Collapse or expand while a row is current:** at most 2 frames off its row are allowed, and 0 were measured in every case.

| Case | Frames recorded | Frames between rows | Off its row while collapsing | First-load frames checked |
|---|---:|---:|---:|---:|
| normal, LTR, light/dark, expanded/collapsed | 42–43 | 14 | 0 | 30 |
| normal, RTL, light/dark, expanded/collapsed | 40–41 | 13–14 | 0 | 30 |
| reduced, all 8 cases | 41–45 | 0 | 0 | 30 |

- The spec ran twice in a row: 16 of 16 both times.
- Frames at 0, 25, 50, 75 and 100 % of the move are in `p30-1/glide-frames.png`. The tab and both curves stay attached in every frame, with no gap, no second tab and no seam.
- `@wakeel/ui` tests: 172, including 3 new stylesheet and markup checks:
  - one notch element, mirrored in RTL;
  - no per-row tab or corners;
  - the transition uses the drawer token, and there is none with reduced motion.

**Notes:**
- In a mid-glide frame, a row the tab is passing over keeps its quiet rail colour on the white tab for about 70 ms. It is legible only in motion, and is not a resting state.
- The Back Office uses the same `FrameNav`, so it glides the same way. Its static shots were re-run (see the PR), but its motion was not separately recorded.

| Metric | Score /10 | Evidence |
|---|---:|---|
| Enterprise Quality | 9 | 16 motion cases and both themes, directions and column widths, plus first load, collapse while current, the gap between routes, and reduced motion. Two real bugs were found by the spec and fixed (the 72 px misplacement and the trailing). |
| Best Practices | 9 | It works from accessible state (`aria-current`) with no extra props. The element is `aria-hidden`. Reduced motion is honoured. It uses token-driven CSS motion, not per-row mount and unmount. |
| Performance | 9 | One `translate` transition on the compositor, no re-renders, observers scoped to the column, and no new dependency. |
| Security | 10 | No data, input, request or permission surface. One CSS custom property on a decorative element. |
| DRY | 9 | One notch for every row of both apps. The per-row corner rules are removed, not duplicated. |
| Clean Code | 9 | One small hook with a doc comment. The dead per-row rules are removed. Tests guard against them coming back. |
| Shareable / Shared | 9 | It lives in `packages/ui` `FrameNav`; the Studio and the Back Office get it unchanged. |

Verdict: PASS.
