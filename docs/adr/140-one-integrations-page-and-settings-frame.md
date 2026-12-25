# ADR-140: One Integrations page, and settings with a column of their own

**Status:** accepted. Eyad asked for it on 2026-12-25: the settings, channels and connections pages are among the most important and looked weak, their icons weakest of all; make them enterprise grade, and merge pages where it helps.
**Changes:** ADR-120 §4 (how an app's mark is drawn), ADR-125 and ADR-135 (the column), ADR-139 §6 (Desk's groups), design system §5.13 (tabs).

## Context

- What a workspace connects was split. Channels sat in Desk and apps under a settings tab in Studio, in two designs. Neither answered "what is connected, and does it all work?".
- A connected channel could not be given another agent without deleting it, although the API allows it.
- Settings was one title over seven tabs, whatever page was open.
- Apps wore a generic icon on a coloured tile: boxes for Odoo, a briefcase for Zoho.

## Options

1. **Restyle each page.** Cheapest; the split stays.
2. **One page inside Desk or inside Studio.** Whoever works on the other side cannot reach it (ADR-136).
3. **One page in settings, which both sides share.** Chosen.

## Decision

### 1. One Integrations page, at `/settings/integrations`
- First **what is connected**, channels and apps together, a row each: logo, state, who answers or where it is, last activity. What needs a person comes first.
- A row opens a panel with its facts and every action. A channel's agent is changed there.
- Then **what can be connected**, by what it is for: Channels, Business apps, Data and developers. One search covers both parts.
- `/channels` redirects here and keeps `?connect=` and `?agent=`, so saved links work.
- Each part follows its own permission as before (`inbox.read` and `inbox.manage_channels`, `integration.read` and `integration.manage`). The API decides.
- An agent's own Integrations page uses the same cards and rows.

### 2. Settings has a column of groups
Workspace (General, Members, Billing), Connections (Integrations, Models, API keys), Security (Audit log). Each page carries its own title. Under 64rem the column becomes a row above the page.

### 3. The main column
Both sides list Integrations with Team and Settings; it replaces Channels in Desk. In Studio, Usage moves up beside Agents, so no group holds more than four rows.

### 4. Real logos
- An app and a channel wear their owner's own logo, unchanged, in its own colour, on a white tile in both themes. This replaces ADR-120's "symbols, never copied logos". The paths are simple-icons (CC0 data), the files the public site already ships.
- The logos stay trademarks of their owners and only identify the product. They are never an accent of the interface.
- What has no brand (a database, a mailbox, website chat) wears a plain icon in ink on the same tile.
- Beside a line of text the mark keeps its small tint, without a tile.

## Consequences

- Colour contrast is not asked of a logo: its name is always written beside it. The plain icons meet 4.5:1.
- The per-app tile colours and their contrast pairs are gone with the white glyphs they were for.
- Database products (PostgreSQL, MySQL) have no logo of their own yet; they share the plain database icon.
