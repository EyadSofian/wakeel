# ADR-080 — A professional Studio: labelled sidebar, live agent cards, an IDE-style Build

**Status:** accepted (Eyad, 2026-12-10)

**Changes:** ADR-065's icon rail and dashboard (replaced), design system §2.1 neutrals and §2.2 type sizes (adjusted), §1 "no identical rounded-card grids" (lifted for the agents home, where each card carries different live data).

## Context

Studio v2 (ADR-079) went live on the ADR-065 look. Eyad found it unprofessional: the icon rail had too few, unlabelled destinations, the icons were weak, the home was a flat block, and the Build screen was cramped. A first attempt at a "liquid glass" restyle was rejected the same evening as looking machine-made. His reference is the standard set by mature agent platforms such as Botpress, but newer and stronger. CLAUDE.md §9 forbids copying Botpress layouts, icons or branding, so the reference is the level of polish, not the screens.

## Decision

1. **Shell.** A labelled, collapsible sidebar (248 px, 64 px collapsed): the workspace switcher on top, the open agent's pages (Build, Test, Runs, Knowledge, Tables, Connections) under the agent's name, the workspace's pages (Members, Models, API keys, Settings), and the signed-in person at the bottom with theme and sign-out. The collapse state is remembered separately for workspace pages (expanded by default) and agent pages (icons by default, so Build has the room). The top bar holds the sidebar toggle, a breadcrumb and the screen's actions.
2. **Icons.** Phosphor Icons (MIT, `@phosphor-icons/react` 2.1.10): regular weight for navigation, fill for the active page, duotone for agent parts.
3. **Neutrals and type.** True neutral greys (no teal tint) so turquoise is the only colour that speaks; the type scale moves one step up (body 14 px, content 15 px, display 28 px). All contrast pairs still pass.
4. **Home.** The workspace header, search, sort and a card or list view, and each agent as a card showing its live messages and errors for the last seven days, the change from the week before and a sparkline, with Test, Edit and more actions. Recent activity (the audit log) sits beside the cards. Numbers come from a new endpoint, `GET /v1/workspaces/:ws/agents/activity`, counting live turns per agent and UTC day; emulator and eval traffic is never counted. Creating and publishing an agent now write audit entries.
5. **Build.** An outline of the agent on the start side (main agent, specialists, tools, knowledge; each group with its own Add), the graph in the middle with Ask AI floating over it, and the selected part's settings on the end side under a header naming the part.

## Consequences

- `LeftRail` is no longer used by the shell; the rail styles remain for now and are removed with the old engine.
- Every Studio screen was re-shot (289 shots, light and dark, two widths, RTL where the screen has it).
- Usage metering, a conversations page and agent avatars are not part of this change.
