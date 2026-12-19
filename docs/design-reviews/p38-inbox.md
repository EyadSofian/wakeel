# Design review: Inbox, Contacts and Channels (Phase 38)

Shots: `apps/studio/.shots/{inbox,inbox-thread,contacts,channels,channels-create}/`, light and dark, 1280 and 1440, with default, empty, loading, error and `rtl`. Baselines are committed under `apps/studio/tests/__baselines__/`.

This is an honest first pass, not a sign-off. Looked at: `inbox-thread` default light 1440, `inbox-thread` rtl dark 1440, `channels` default light 1440, `channels-create` default light 1440. The other states and sizes were generated and pass the pixel comparison against themselves, but a person has not opened each one.

## Found and fixed on the first look

| # | What was wrong | Fix |
|---|---|---|
| 1 | The conversation pane showed alone and the page header was scrolled out of view: Tailwind's `md:` breakpoints do not exist in this design system (`--*: initial`), and `scrollIntoView` scrolled the page. | Layout moved to `styles/inbox.css` with a container query (the system's own method); the thread scrolls its own log. |
| 2 | The view switcher was a pill that clipped its second row ("Failed sends", "Resolved" were missing). | Wrapping chips. |
| 3 | The channel row's four buttons were clipped at the table edge. | One Actions menu. |
| 4 | System lines written by the platform were English sentences, shown as is in the Arabic interface. | Stored as codes, translated by the Studio. |

## Still open

- The 19-question checklist (design system §8) has not been answered state by state. Needs a person's pass on every shot, especially the loading and error states and the narrow (one-pane) layout, which has no shot yet.
- The thread's last line in the 1440 shots sits under the composer until the log finishes scrolling; confirm in a real browser.
- No motion review was done (`pnpm studio:motion`).
