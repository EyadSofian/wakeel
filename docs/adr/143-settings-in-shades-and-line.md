# ADR-143: Settings in shades and line, a full integrations catalogue, and one typeface

**Status:** accepted. Eyad asked for it on 2026-12-25. First: Models, API keys and Audit log are white pages with scattered text and no shapes; Billing, Members and General look poor and so does their font; Integrations should be full of integrations; models need their logos; the phone's "More" panel and settings strip are ugly. Then, on a first version with coloured icon tiles: that is what makes it look machine-made; build the depth from shades and borders, and let the icons move when touched.
**Changes:** ADR-118 (colour in settings), ADR-120 and ADR-140 (Integrations, the settings frame), ADR-141 §2 (the "More" panel), ADR-065 (the Studio's Latin typeface), ADR-089 ("ships no third-party logos").

## Options

1. **Coloured tiles and tinted number cards**, as on the home page. Built, looked at and refused: every block shouts, and the colour says nothing.
2. **Plain tables on white.** What was there.
3. **Neutral shades, one line weight, movement on touch.** Chosen.

## Decision

1. **A block is a tray with a panel set into it.** The tray, one shade down, carries the title and the foot; the content sits on the panel. Numbers share one panel divided by lines.
2. **In settings, colour means a state, the main action or a company's own logo.** Icons are single-colour lines without a tile. People are initials in ink on grey; you are the one in ink.
3. **Icons answer the hand.** Under the pointer a line icon draws itself once, the gear turns, and the page just opened lands with a small bounce. It applies to the column, settings and the phone's bar, uses motion tokens, and is off with reduced motion.
4. **Integrations lists what is not built yet, and says so.** 64 names by kind stand under "Coming next", each marked "Soon", with no button. They live in `routes/integrations/coming.ts`; one that is built moves to `CATALOG`. The search also knows the names people say in Arabic.
5. **Logos are files in `apps/studio/public/product-logos`**, always on a white tile. Sources and licences are in `THIRD_PARTY_NOTICES.md`. A logo names the product it connects to and implies no partnership. The folder is not called `logos`: on wakeelk.org that path belongs to the public site.
6. **Models are lines under the company that makes them**: name, what it can do, plan, state. The readable name comes from `model-look.ts`; an id it does not know is shown as it is.
7. **The Studio uses IBM Plex Sans**, the family design system §2.2 already names, drawn together with the Arabic one. `fonts-studio.css` is the Studio's; the public site and the Back Office keep Plus Jakarta Sans.
8. **On a phone** the title of a settings page opens the list of pages, and "More" is a panel as tall as its content over the bottom edge.
9. **The settings styles load with the settings pages**, not with the first screen (ADR-102).

## Consequences

- Every Studio picture changes, because the typeface does.
- The home page and the Desk keep their coloured number cards. Whether they follow is Eyad's call.
- The catalogue is a promise: a name nobody asks for should leave it.
