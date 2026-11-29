# ADR-064 — A white, premium demo chat page with rich message cards

Status: proposed (Eyad asked on 2026-11-30 for an enterprise, premium, white chat UI with a light glass effect, course pictures with prices, tables and carousels) · Date: 2026-11-30 · Task: 15.7 (Engosoft agent MVP)

## Context

The demo page (ADR-061) followed the device's theme, so on Eyad's phone it was dark, and it drew every bot reply as a plain bubble: price cards were text with a link under them, tables were raw pipes, and there was no sense of who was talking. The theme also resets Tailwind's defaults (`--*: initial`), so the page's `max-w-3xl` never applied and the column ran edge to edge.

## Decision

- **Light only.** The demo page pins `data-theme="light"`; the Studio keeps following the system.
- **Glass where ADR-033 already allows it:** the header (`.wk-glass-bar`) and a floating composer (`.wk-glass`), both floating over the transcript. No gradient, no glow; `prefers-reduced-transparency` makes them opaque as before.
- **Who is speaking:** the assistant's avatar and name start each run of bot messages; follow-ups line up under it. A welcome screen offers four starters.
- **Rich messages, shared with the Studio emulator:** cards get a picture frame, prices as label/value rows (a " · " part becomes a detail line) and pill buttons; tables sit in a framed panel; markdown gains https-only images, so a table or answer can show a thumbnail.
- **Two tokens:** `--size-chat-column` (768 px) for the chat column and `--size-card-media` (160 px) for a card's picture.

## Consequences

- The Studio emulator shows the same richer cards and tables; its layout and composer do not change.
- Course pictures need the bot to send `imageUrl` on its price cards and to be allowed card, carousel and image messages: a change to the Engosoft bot definition, published from the Studio.
