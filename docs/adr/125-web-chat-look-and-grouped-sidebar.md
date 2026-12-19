# ADR-125: The web chat's two-colour look, and a sidebar that shows one level at a time

**Status:** proposed
**Date:** 2026-12-19
**Builds on:** ADR-092 (dashboard frame), ADR-089 (sidebar rows), ADR-114 (web chat channel), ADR-124 (customise your web chat)

## Context

On 2026-12-19 Eyad reviewed the "Customize your web chat" screen (PR #357). He made three points:

- The widget looked dated.
- It used a single colour he found hard on the eye, the Engosoft teal of the fixtures.
- The Studio sidebar had grown to about seventeen rows, mixing the open agent's pages with the workspace's, so it no longer read as organised.

He rejected a first try that put a white sheen over the brand colour ("glass") and asked for something softer, "liquid not glass", using **all** the brand's colours, not one. He pointed at Botpress as a reference for how a mature product groups its navigation and its webchat settings. We take concepts only; we copy no code, layout or text (CLAUDE.md §9).

Design system §1 bans gradients and glow in the Studio. The widget does not run in the Studio. It runs on the customer's site, with its own stylesheet, and only the customer's site's visitors see it.

## Decision

### 1. The widget has two brand colours

- `WebChatWidget` gains an optional `accentColor` (`#rrggbb`). `widgetSettings()` returns it as `accent`.
- The main colour is used for the visitor's messages, the launcher, the avatar and the typing dots. It also flows into the header.
- The second colour is used for the send button and a popup's main button.
- The defaults become Wakeelk's own palette: turquoise `#2bcfce` and orange `#ec4d25`. The greys of design system §2 are used for surfaces and text.
- The text on each colour is whichever of ink or white has the higher contrast, computed in the widget. A light brand colour therefore gets dark text. Words and lines drawn in the main colour on white use the colour deepened toward ink, so they stay readable.

### 2. The widget's look: calm and fluid, not glossy

- **Surfaces.** A white panel with a 24 px radius, a hairline edge and a soft layered shadow. Only the panel, the popup and the launcher float, so only they carry shadows.
- **Header.** An off-white header. The two brand colours flow in from its two corners as wide, soft radial washes at low strength; the main colour sits on the reading side's start. There is no white sheen and no blur.
- **Launcher.** It gets one soft light pooled in its upper corner, like a drop, and a shadow tinted with its own colour.
- **Messages.** The bot's bubbles are light grey and the visitor's are in the main colour. Each has a small tail corner.
- **Composer.** The suggestions are outlined pills. The composer is a single grey pill holding a round send button with an arrow, which flips for Arabic.
- **Typing and opening.** Typing shows three dots. The panel opens with a short eased scale and fade, which is turned off under `prefers-reduced-motion`.
- **Avatar.** Without a picture, the avatar shows the first letter of the chat's name on the main colour.

This exception covers the widget's own stylesheet (`apps/channels/src/widget.ts`) only. The Studio keeps design system §1 unchanged.

### 3. The Studio sidebar shows one level at a time

`navGroups()` (`apps/studio/src/shell/nav-groups.ts`) is the single source of the rows.

The workspace column has four groups:

| Group | Rows |
|---|---|
| (no label) | Agents, Inbox |
| Customers | Contacts, Channels |
| Sales | Deals, Tasks, Pipelines |
| Workspace | Usage, Team, Workspaces (when the api has agencies), Settings |

The agent column, shown on any page of an open agent, has five groups:

| Group | Rows |
|---|---|
| (no label) | All agents (the way back), then the agent itself under its own name (Build) |
| Build | Knowledge, Tables, Integrations |
| Go live | Web chat, Versions |
| Watch | Conversations |
| (no label) | Agent settings |

No group holds more than four rows. Every row has an icon and a label. The icons are lucide, which ADR-092 already uses.

### 4. The web chat screen

- Each part of the form is a card with a hairline edge. The long form reads as a few steps.
- The preview stands in a drawn browser: an address bar showing the page being tried, over the page's canvas. Only this drawn browser carries the lifted shadow.
- The page controls (address, title, visitor) fold under "Try another page", so the widget is the first thing seen.

## Options considered

1. **One colour, made glossier.** This was tried, and Eyad rejected it as glass.
2. **A full theme editor with font, radius and light or dark.** Botpress offers one. It is more to build and test, and Eyad asked for the brand's colours, not a theme editor. It is left for later.
3. **Keep both levels in the sidebar.** That keeps Inbox one click away from inside an agent. But it is the crowding Eyad objected to. The way back is one click.

## Consequences

- **The default colour changes.** Any `web_chat` channel without a stored `color` draws in turquoise and orange instead of `#0e7c7b`. Before release, check that production channels that should keep their colour (Majed) have it stored.
- **Inbox from inside an agent.** It is reached through "All agents" (one click more than before).
- **Baselines.** Every screen with a sidebar changes. All Studio screenshot baselines are refreshed in the same PR.
- **The ADR-124 table.** It gains the `accentColor` key.
