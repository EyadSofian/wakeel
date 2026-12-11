# ADR-082 — Glow and glass, in Wakeelk's colours

**Status:** accepted (Eyad, 2026-12-11: "put glow, a glass effect or a liquid effect, strong, but premium and enterprise, not looking AI-made")

**Changes:** design system §1 and §2 "no gradients, glows or blur" for the cases below; extends ADR-033's glass and run sweep; sits on ADR-080's neutral greys and turquoise.

## Context

ADR-080 made the Studio calm and professional. Eyad wants more presence where work happens: the knowledge being read, the agent being built, the agent answering. His references (purple glass ingestion panels, a stack of file cards, a staged embedding timeline) are inspiration only; the identity stays Wakeelk's: neutral surfaces and one turquoise.

## Decision

- **Light means "working now".** A light that travels around the border (`wk-processing`) and a turquoise glow (`wk-glow`) mark only what is running at this moment: the build step in progress, later the ingestion stage and the agent answering. They stop when the work stops; a finished step gets one short green flash (`wk-processed`).
- **Glass is for what floats** (`wk-glass-panel`): the vibe card, menus, activity panels. A lit top edge and a thin border, blur behind, text always on an opaque enough tint.
- **Halo** (`wk-halo-backdrop`): one soft turquoise light behind a hero, static.
- **Drawings** of what a step does (reading a site, scanning pages, embedding nodes) are symbolic; numbers on screen are always the backend's.
- All values are tokens (`--glow-*`, `--glass-*`, `--sweep-loop`, `--scan-loop`, `--float-loop`, `--glow-step`) in `packages/ui/src/glow.css`; deleting the file removes the layer.
- `prefers-reduced-motion` stops every loop (the sweep rests at a fixed angle); `prefers-reduced-transparency` makes glass opaque.

## Consequences

The review checklist's question 2 accepts glow, sweep and glass exactly in these uses. Purple, neon, glow on idle surfaces and blur on text remain failures.
