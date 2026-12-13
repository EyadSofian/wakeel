# Design review: p33-3-4, deterministic canvas shots

## The problem

Agent-build shots failed a different image on each run, by about 1% (the cards a pixel apart), which made the screenshot review untrustworthy. Four causes:

1. **Two fits raced.** The graph had ReactFlow's `fitView` on, and Build also fitted the agent with its own rule (`use-agent-fit.ts`). Whichever ran last decided the view, and Build's "has the person moved it?" check then treated ReactFlow's fit as a person's pan and kept it.
2. **The fit could run on guessed sizes.** It could run before the cards were measured. Build's nodes are controlled, so `useNodesInitialized` (computed when the nodes prop changes, before measuring) never turns true and could not be used as the signal.
3. **Fractional offsets.** The fit produced offsets like 385.6 px, so the same agent in the same box drew a sub-pixel apart from one fit to the next.
4. **Shots taken mid-fit.** A shot could be taken between the fit and the refit that follows the column folding (ADR-101).

A fifth, unrelated source: the connection screen's curl sample prints `window.location.origin`, so each preview port (4173, or a session's private one) gave a different baseline.

## What changed

- **One fit.** `AgentGraph` takes `fitsItself` (default true, so the test page is unchanged). Build passes `false` and owns the fit.
- **Measured sizes.** `useCardSizes()` reads the measured sizes ReactFlow keeps in its store.
  - Build fits once every card is measured, then on the existing triggers (panels, rows, parts, resize).
  - It fits again, keeping a view the person moved, when a card is measured again, for example when its font arrives and changes its height.
- **Whole pixels.** The fit rounds the viewport offsets to whole pixels.
- **Settled shots.** `tests/settle.ts` `readyForShot` runs before every Studio shot:
  - `settleCanvas` waits until each canvas (box, viewport transform, every card's position and size) has held still for ten animation frames. A page without a canvas returns at once.
  - `steadyOrigin` writes the page's origin as one fixed value (`https://studio.wakeelk.test`) in code samples only. This keeps the sample visible, which a mask would not.

## Evidence

| Run | Result |
|---|---|
| Before this PR (p33-3-3, two full runs, no changes in between) | 12 and 13 failures, a different set each time: agent-build at 1440 and the layout canvases, each a whole-canvas shift of one pixel |
| First fix (one fit, whole pixels, settle), two full runs | 12 and 13 failures. The measured offset was 0 px across and 1 px down: the fit used card heights measured before the font loaded |
| Final (refit when a card is measured again), baselines re-shot once, then two full runs with no changes | **835 passed** and **835 passed** |

A shot of the canvas now depends only on the agent and the box, not on timing or the preview port.

## Checklist (design system §8)

| # | Question | Result | Evidence |
|---|---|---|---|
| 1–6 | Accent, decoration, status, dark, type, case | Pass | No visual rule changed. |
| 7 | Clipping | Pass | The agent is centred and pinned to the top as before (`agent-build default`). |
| 8–12 | Radii, shadows, spacing, grids, icons | Pass | Unchanged. |
| 13 | Clarity | Pass | Unchanged. |
| 14 | Space | Pass | Unchanged. |
| 15 | RTL | Pass | `agent-build rtl` fits the same way (the canvas keeps its own frame). |
| 16 | Copy | Pass | The curl sample shows a fixed origin in shots only; the app still prints the real one. |
| 17 | States | Pass | Loading, empty and error canvases have no nodes; `settleCanvas` returns at once. |
| 18 | Focus | Pass | Unchanged. |
| 19 | Unconsidered | Pass (second pass) | First pass: with ReactFlow's fit off, the guard on `node.measured` (absent on controlled nodes) blocked every fit and the cards sat at the origin. The fit now reads the store. |

## Quality gates

## Studio canvas fit and shot determinism
- **Scope:** Build's canvas fit; the shot harness.
- **What was changed:** see above.
- **Dead code removed:** the second, implicit fit on Build.
- **Shared code/components improved:** `AgentGraph.fitsItself`; `tests/settle.ts` (`readyForShot`), used by every shot spec.
- **Functional fixes:**
  - Build no longer has two fits racing, so a person's pan is no longer mistaken for, or overwritten by, ReactFlow's fit;
  - the view lands on whole pixels, so card edges and lines are crisp.
- **Security checks:** not applicable.
- **Performance checks:** one fit instead of two on open; the store selector is a size check over the cards, and changes only when a card is measured.
- **Notes:** none.

| Metric | Score /10 | Evidence |
|---|---:|---|
| Enterprise Quality | 9 | The full suite is green twice in a row with no changes in between. |
| Best Practices | 9 | One owner for the fit; the signal is read from the library's store; tests wait on state, not on time. |
| Performance | 9 | One fit instead of two. |
| Security | 9 | No change. |
| DRY | 9 | One `readyForShot` for every spec. |
| Clean Code | 9 | Each cause is fixed where it lives, with a comment saying why. |
| Shareable / Shared | 9 | `fitsItself` lets any screen own its fit. |
