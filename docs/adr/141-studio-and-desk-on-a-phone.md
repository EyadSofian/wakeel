# ADR-141: Studio and Desk on a phone

**Status:** accepted. Eyad asked for it on 2026-12-25: people will need to talk to customers, follow their agent and see tickets from a phone.
**Changes:** ADR-125 and ADR-135 (the column, under 768 px), design system §5 (a new §5.17).

## Context

Every page was drawn for 1280 px and up. On a phone the column took two thirds of the screen, a conversation shared what was left with its list, tables ran off the side, and the contact of a conversation could not be seen at all under 1280 px.

## Options

1. **A separate mobile app.** Push notifications and a home-screen icon, but a second product to build and release.
2. **A menu button that opens the column.** Least work; every move costs two presses, and the waiting count is hidden.
3. **The same pages, laid out for a phone, with a bar at the bottom.** Chosen.

## Decision

Under 768 px:

1. **A bar at the bottom** replaces the column. It holds up to four pages of the open side, and "More", which opens the whole column in a panel.
   - Desk: Inbox (with its waiting count), Tickets, Tasks, Contacts.
   - Studio: Agents, Usage, Integrations, Team. Inside an agent: All agents, Build, Knowledge, Watch.
   - The bar leaves while a conversation is open, so the reply box sits on the keyboard. The conversation's own Back returns to the list.
2. **One pane at a time.** The inbox is the list or the conversation. A record opened beside a list covers it.
3. **Lists, not wide tables.** A row's name takes its own line and its facts follow. `Table` takes `stack` where the values read without their header. Other tables scroll sideways inside their own box, which the keyboard can reach.
4. **Build shows the agent's settings.** The drawing needs a wider screen. Test opens as a page.
5. **Fields use 16 px text**, because iOS zooms the page into anything smaller.

Under 1280 px, a conversation's Details button opens the contact as a panel.

## Consequences

- The limit lives in two places, `shell/use-phone.ts` and `styles/phone.css`; a test at 767 and 768 px holds them together.
- One small file of styles loads for everybody. CSS that nothing used was removed to make room.
- No API or permission changes.
- Not here: notifications when the page is closed, installing to the home screen, and the drawing on a phone.
