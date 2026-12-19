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
- The main colour is used for the visitor's messages, the launcher, the avatar and the typing dots.
- The second colour is used for the send button and a popup's main button.
- The defaults become Wakeelk's own palette: turquoise `#2bcfce` and orange `#ec4d25`. The greys of design system §2 are used for surfaces and text.
- The text on each colour is whichever of ink or white has the higher contrast, computed in the widget. A light brand colour therefore gets dark text. Words and lines drawn in the main colour on white use the colour deepened toward ink, so they stay readable.

### 2. The widget's look: flat and calm

Eyad reviewed two tries on 2026-12-19:

- The first had a white sheen over the brand colour. He called it "glass".
- The second had the two brand colours washing into the header. He called it "very AI, gradients".

He asked for the plain look of a mature webchat. So the widget has **no gradient, no glow and no blur anywhere**.

- **Panel.** A panel in the theme's surface colour, with a hairline edge, a 24 px radius and one soft shadow, since it floats.
- **Header.** One line: the small round picture with an online dot, the name, and two quiet icon buttons on the end, New conversation and Close.
- **First view.** At the top of the conversation: the picture large, the name and the subtitle, then the greeting and the suggested questions.
- **Messages.** The bot's bubbles are the theme's soft grey and the visitor's are in the main colour. Each has a small tail corner.
- **Composer.** The suggestions are outlined pills. The composer is a single grey pill with a round send button in the second colour; its arrow flips for Arabic.
- **Launcher.** A flat circle in the main colour, or the uploaded picture. It turns into a chevron while the chat is open.
- **Typing and motion.** Typing shows three grey dots. The opening scale-and-fade and the dots stop under `prefers-reduced-motion`.
- **Theme.** `theme: light | dark` swaps the panel's neutrals. These are Wakeelk's greys, not new colours.
- **New conversation.** It forgets the visitor's session on this browser and shows the first view again.

### 2a. The picture is uploaded, not linked

Builders upload a picture instead of typing an address.

- **In the Studio.** The Studio cuts the picture to a centred 256 px square, as WebP where the browser can write it and PNG otherwise. It sends it to `POST …/channels/{id}/widget/avatar` as base64.
- **On the api.** The api checks that the bytes are the type they claim (PNG, JPEG or WebP by their magic numbers) and that they are 256 KB or less. It keeps them in the channel's settings under `avatarImage`. That is not a widget key, so a widget save never touches it and the ETag is unchanged. The api answers with the address to put in `avatarUrl`: `<public base>/chat/v1/{id}/avatar/{hash}.{ext}`.
- **On channels.** The channels service serves the picture from the channel row by that hash. It sends `immutable` caching, `nosniff` and `default-src 'none'`, so a new picture is a new address. The service needs no object-store credentials.

### 2b. Ways to put the chat on a site

The Deploy page offers three ways:

- **Share a link.** `GET /chat/v1/{id}/page` is a page of its own that the chat fills. Its CSP is `script-src 'self'`, and the title is escaped. Its calls are same-origin, which the browser states in `sec-fetch-site` and a page's script cannot set. Those calls are accepted even when the channel lists allowed sites. Every other origin is still checked.
- **Floating button.** The script tag as before.
- **Inside the page.** The script tag with `data-target="<element id>"`. The chat fills that element and stays open, with no launcher, no popups and no close button. It does not take focus.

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

- **Pages.** Web chat has four pages, shown as rows under it in the sidebar while it is open: Identity, Appearance, Popups and Deploy (`?tab=`). The page's tab bar is gone.
  - Identity has the name, subtitle, picture upload, greeting and suggestions.
  - Appearance has the two colours, light or dark (drawn as two small cards), the language and the corner.
- **Cards.** Each part of the form is a card with a hairline edge.
- **Preview.** The preview stands in a drawn browser: an address bar over the page's canvas. Only this drawn browser carries the lifted shadow.
- **Page controls.** The address, title and visitor fold under "Try another page".

## Options considered

1. **One colour, made glossier.** This was tried, and Eyad rejected it as glass.
2. **A full theme editor with font, radius and light or dark.** Botpress offers one. It is more to build and test, and Eyad asked for the brand's colours, not a theme editor. It is left for later.
3. **Keep both levels in the sidebar.** That keeps Inbox one click away from inside an agent. But it is the crowding Eyad objected to. The way back is one click.

## Consequences

- **The default colour changes.** Any `web_chat` channel without a stored `color` draws in turquoise and orange instead of `#0e7c7b`. Before release, check that production channels that should keep their colour (Majed) have it stored.
- **Inbox from inside an agent.** It is reached through "All agents" (one click more than before).
- **Bundle budget.** The grouped sidebar is in every first load. Studio first-load JS measures 196.2 KB, and Eyad raised the ADR-102 budget from 196 to 197 KB (2026-12-19, recorded in ADR-102).
- **Baselines.** Every screen with a sidebar changes. All Studio screenshot baselines are refreshed in the same PR.
- **The ADR-124 table.** It gains `accentColor` and `theme`. The view gains `pageUrl`. There is a new route for the picture upload.
- **Botpress as a reference.** Eyad asked for "like Botpress". We take the concepts: one-line header, a large first view, pages under Web chat, a share link and a floating or embedded choice. We do not copy its code, icons, text or exact layout (CLAUDE.md §9). Its voice input, sound toggle and branded footer are left out.
- **Not yet.** A font choice, the corner radius, and an integration hub. The hub is a product question for Eyad; see the PR.
