# ADR-086 — A simpler Studio: one labelled sidebar, a two-zone Build, a tools catalogue and build motion

**Status:** accepted (Eyad, 2026-12-12: "موافق على ADR-086"). Navigation and the Build layout are superseded by ADR-089 (accepted the same day); the motion tokens and the catalogue's "Needs" lines stay. Context (Eyad, 2026-12-12: "the Studio should be simpler so anyone vibe coding can use it"; "the sidebar looks very hard, honestly I don't even understand it"; "the animation is weak, it needs to be stronger")

**Changes:** ADR-080 (sidebar collapses to icons inside an agent; Build has an outline, the graph and a docked inspector), ADR-084 (sidebar groups), p22-1 Build layout (outline + graph + floating Ask AI + inspector), design system §2.6 motion tokens (adds tokens; removes none).

## Context

Inside an agent the Studio showed four zones at once:

1. the sidebar, which inside an agent starts collapsed, so it is a column of 13 unlabelled icons (Home, six agent pages, five workspace pages, the account);
2. the agent outline (every part, grouped, each group with its own +);
3. the graph, fitted to what is left, so its cards render at about half size and their text cannot be read at 1440 px;
4. the inspector, docked open all the time, showing the main agent's fields even when nothing was chosen.

The outline and the graph show the same thing twice. Ask AI floats over the graph as a bar, so the one control a non-technical builder needs most looks like a search field. The Add component dialog is a plain list that does not say what a tool needs before it works. Motion exists (ADR-033, ADR-082) but Build has none: the graph appears all at once and a new part just pops in.

## Options

**A. Keep the four zones; expand the sidebar by default.** Fixes the unlabelled icons, keeps everything else. Build becomes tighter still: a 248 px sidebar plus a 336 px outline plus a 360 px inspector leaves under 500 px for the graph at 1440.

**B. Two zones: the Architect and the agent (recommended).** The sidebar is labelled everywhere and shorter. Build is the Architect on the start side (describe a change in plain words, review it, apply it) and the agent graph filling the rest, with full-size cards. The outline goes: the graph already shows every part, and the graph gains a toolbar with Add component. The inspector becomes a drawer that slides in over the graph only after a part is selected, and closes with its close button or Escape.

**C. An outline only, no graph.** Simplest, but Eyad chose the graph view on 2026-12-11 (p22-1 mockups) and the Test screen lights parts of the same graph during a run.

## Decision

Option B.

### Navigation

- The sidebar is expanded by default on every screen, agent screens included. It can still be collapsed with the top bar's toggle; the choice is remembered (one key for both scopes).
- Rows, top to bottom: the workspace switcher; **Agents** (the home page, renamed from Home because that is what it lists); when an agent is open, the agent card and its pages in two labelled groups:
  - **Set up:** Build, Knowledge, Tables;
  - **Go live:** Test, Connections, Runs;
- then **Workspace:** Agency (only when the api has agencies), Settings. Members, Models and API keys stay reachable as tabs of Settings, which already has them, so the sidebar loses three rows.
- Collapsed, every row keeps its tooltip and accessible name.

### Build

- Two zones: **Wakeelk Architect** docked on the start side (`--size-architect`, 360 px) and the **agent graph** in the rest.
- The Architect panel: a short line on what it does, three example requests as chips that fill the box, the last request and its proposed changes (unchanged review: Kept / Add per part, Undo all, Apply changes), and the request box pinned at the bottom (multi-line, Enter sends, Shift+Enter breaks the line).
- The graph: fitted with a higher minimum zoom (0.7), so cards stay readable; the person pans for the rest. A toolbar on the graph holds zoom, fit and **Add component**.
- The inspector: a drawer from the end edge, `--size-inspector` wide, over the graph, with a hairline and the floating shadow (it floats, so the shadow is allowed). It opens when a part is clicked (or added) and closes with its close button or Escape; nothing is selected when Build opens.

### Tools catalogue (Add component)

- A dialog with a search box, category tabs (All, Agents, Tools, Knowledge) and a grid of cards, two per row.
- Each card: the category tile, the name, one line on what it does, and a "Needs" line (for example "Your API's address" for HTTP request, "A table in this workspace" for Table, "Someone on your team to take the chat" for Human handoff). Disabled cards say why (for example "Add documents in Knowledge first").

### Motion (design system §2.6, additions only)

New tokens in `packages/ui/src/motion.ts`, mirrored in `tokens.css` where CSS uses them:

| Token | Value | Used for |
|---|---|---|
| `build.each` | 70 ms | the agent's cards arriving one after another when Build opens or after the Architect applies a change |
| `build.maxItems` | 12 | cards after the 12th arrive with the 12th |
| `drawer` | spring, 280 ms visual, bounce 0 | the inspector drawer sliding in from the end edge |
| `screen.rise` | 10 px | a screen's content rising as it enters |

Hover lifts a card by `lift.y` and press scales by `press.scale` (ADR-033 tokens). A card the Architect just added rises with `liquid.expressive`. With reduced motion every one of these is the 80 ms opacity change, nothing travels or cascades (§2.6 unchanged). No gradient, glass or glow is added; the working-part light (ADR-082) stays the only glow on Build.

## Consequences

- Graph cards render at full size at 1440; long agents need a pan, which the toolbar's fit button undoes.
- Builders lose the always-visible outline. Every part is still one click away on the graph, and the Test screen's graph is unchanged.
- Members, Models and API keys are one click further (through Settings). Workstream "platform-managed models" may remove the Models tab; this ADR does not depend on it.
- Screenshot baselines for every screen change (the sidebar is on all of them) and are re-shot in the same PR.
- `useSidebarCollapsed` keeps its signature; the stored "agent" key is no longer read.
