# Design review: files, templates and assigning in the inbox (batch 2 of the 2026-12-25 product map)

Screens: inbox-files (default, rtl) · inbox-closed (default, rtl) · inbox-templates (default, empty, loading, error, rtl) · inbox-template-fill (default, rtl) · inbox-assign (default, rtl) · channels-templates (default, empty, rtl).
Taken in light and dark, at 1440 and 1280, against the mock API. Opened and looked at: a sample in both languages and both themes, not every file.

## Pass 1

| # | Check | Result | Evidence |
|---|---|---|---|
| 1 | Accent use | **fail** | "Send template" stood in the footer, disabled, before any template was chosen, and over an error |
| 2 | Gradient, glow, decoration | pass | None added |
| 3 | Status colours | pass | Red only on a file that failed, was too large or was refused |
| 4 | Dark hierarchy | pass | Same order of emphasis as light |
| 5 | Weights and sizes | pass | Tokens only; `tokens-only` passes |
| 6 | Sentence case | pass | "Send a template", "Assign to a teammate" |
| 7 | Clipped or overlapping | **fail** | At 1280 the template list pushed "Update the list" off the screen; the closed-window hint wrapped to eight lines; the customer's name shrank to one letter |
| 8 | Radii | pass | Existing tokens |
| 9 | Shadows | pass | None added |
| 10 | Spacing | **fail** | The preview's text was indented with no visible box around it |
| 11 | Card grid | pass | Templates are a list |
| 12 | Icons | pass | One set, one size |
| 13 | Selected and primary | **fail** | With the window closed the way on (a template) was a small button among others |
| 14 | Empty or cramped | pass | |
| 15 | RTL | **fail** | "اكتب ردًا" stood on the left: `dir="auto"` reads an empty box as left to right |
| 16 | Names and errors | **fail** | "rejected" was shown in English inside the Arabic list; a failed list had no way to try again |
| 17 | States | **fail** | A picture that loaded late left the newest message below the fold |
| 18 | Focus ring | pass | On the first field of each dialog |
| 19 | Least considered element | noted | The browser's own audio player. It works in both themes; a player of our own is a later choice |

Fixes made: the send button appears once a template is chosen; dialogs scroll inside themselves; the closed window is a line above the box with "Send a template" as its main action; beside the customer panel the holder's tag gives way to the name; the preview has a border; an empty box follows the page's direction; known WhatsApp statuses are translated; "Try again" on a failed list; the conversation stays at its newest line, with a browser test.

## Pass 2

1, 7, 10, 13, 15, 16 and 17 pass. A long file name that mixes Arabic and a Latin ending is cut in the middle by the browser's ellipsis; the full name is in its tooltip.

## Baselines

New pictures for the six screens. The channels pictures were already out of date (sidebar icons and earlier redesigns, last saved before them) and were refreshed. No motion was added, so there is no motion review.

## After ADR-140 (one Integrations page)

The channels page is gone, so a WhatsApp number's templates open from its panel in Settings, Integrations: a button beside the other actions, shown to whoever may manage channels. The dialog opens over the panel, and closing it returns there. Looked at in English and Arabic, light, and the panel itself in dark at 1280: the four actions wrap to a second row without being cut. The empty list now names the new place.

## After ADR-141 to ADR-143 (phone, readable lines, new typeface)

All 64 pictures were retaken because the typeface changed. Six were looked at on a desktop, light and dark, in both languages: the layout is the same. The attached files, the closed window, the template list, filling a template, and a number's panel and templates were also looked at 390 px wide in both languages: nothing is cut, long lists scroll inside the dialog, and its buttons stay in view. Nothing had to change.
