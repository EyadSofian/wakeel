# Design review: p48-5 The web chat's two-colour look and the grouped sidebar (ADR-125)

**Screens.** The web chat screens, all six (`web-chat`, `-popups`, `-focus`, `-chat`, `-install`, `-draft`), in every state, plus every other screen with the sidebar. Light and dark, at 1280 and 1440. Baselines are in `apps/studio/tests/__baselines__/`.

**Also checked on the real stack.** A local api, channels service, Postgres and the Studio dev server: `test-results/webchat-local`, synthetic account. The checks ran in headless Chromium at 1440 and 1211.

## Eyad's review, 2026-12-19, and what changed

| # | Fail (Eyad) | Fix |
|---|---|---|
| 2, 4 | The first try put a white sheen over the brand colour. Eyad: "glass, very ugly". Over it, a drawn site page sat on top of the widget and covered it. | The sheen is gone. The header is off-white, with the two brand colours flowing in softly from its corners. The drawn site page is removed. The preview is an address bar over the page's canvas. |
| 1 | One teal colour, hard on the eye. "Use all the brand's colours." | The widget has a main and a second colour. They default to Wakeelk's turquoise and orange, with the greys for surfaces. The text on each colour is whichever of ink or white reads better. |
| — | The widget looked dated. | It now has: <ul><li>a 24 px panel;</li><li>grey bot bubbles with a tail;</li><li>outlined suggestions;</li><li>a single pill composer with a round send button;</li><li>three typing dots;</li><li>the avatar's first letter;</li><li>a launcher that turns into a chevron while open.</li></ul> |
| 11 | The sidebar was crowded and unorganised, with about 17 rows. | It shows one level at a time, in labelled groups of at most four rows (`navGroups`): <ul><li>the workspace: Customers, Sales, Workspace;</li><li>an agent: All agents, Build, Go live, Watch.</li></ul> |

## Eyad's second and third review, 2026-12-19

| # | Fail (Eyad) | Fix |
|---|---|---|
| 2 | The corner washes were "very AI, gradients". | All gradients are removed from the widget. The header is one flat line: picture, name, New conversation, Close. The first view shows the picture large with the name and subtitle. |
| — | A picture had to be typed as an address. | Upload picture: the image is cut to a 256 px square, checked on the api by its magic bytes, and served by the channels service. |
| 11 | Web chat settings should be pages, as in the reference. | There are now four sidebar sub-rows under Web chat: Identity, Appearance, Popups and Deploy. The tab bar is removed. |
| — | Linking a website: there was only one tag. | Deploy now offers a share link to the chat's own page, plus a choice between a floating button and "Inside the page" (`data-target`). |
| — | No dark widget. | Appearance offers Light and Dark, drawn as two small cards. |

## Found on the real stack, not in the mock shots

| # | Fail | Fix |
|---|---|---|
| 14 | At a 1211 px window, the field pairs were squeezed into two narrow columns, with labels wrapping word by word. | The pairs stack when two fields do not fit (`auto-fit` with a minimum of 0.7 × `--size-inspector`). |

The in-app review browser blocks frames from a second local port (`ERR_BLOCKED_BY_CLIENT`), so the preview stayed on "Loading the preview" there. Headless Chromium loads it from the real channels service, with the real CSP (`frame-ancestors http://127.0.0.1:5173`). It updates as fields change, and a save followed by a reload keeps the values. This is a limit of the review browser, not of the page.

Also tried on the real stack:
- **Picture upload.** A real 160 px PNG went through the Studio's Upload picture, was cut to a square and stored as WebP. Its address `…/avatar/<hash>.webp` answered 200 from the channels service.
- **Shared page.** `/chat/v1/<id>/page` loaded the script, opened a session and started reading messages (all 200).
- **Embed script.** The script a site loads carries the saved title and the second colour.
- **Not checked.** Locally the public address is http, and the widget accepts only https pictures, so the uploaded picture does not show in the local preview. In production the address is https.

## The checklist

1. **Pass.** In the Studio, the accent appears only on the active tab, the one filled action and focus. The widget's colours are the customer's settings.
2. **Pass.** There is no gradient, glow or blur in the Studio or in the widget.
3. **Pass.** Status tones are unchanged. The green online dot in the widget is the widget's own.
4. **Pass.** In dark, the cards are `--bg-surface` on the canvas and the drawn browser keeps its hairline. The widget stays light, as it does on a site.
5. **Pass.** The type uses token sizes. The widget uses 16 px for the title and 15 px for the body.
6. **Pass.** Labels are in sentence case: "All agents", "Go live", "Second colour", "Try another page".
7. **Pass.** Nothing overlaps since the drawn site page was removed. Arabic names in the sidebar and the widget use `dir="auto"`.
8. **Pass.** The radii follow the hierarchy: controls `--radius-sm`, form cards `--radius-lg`, the drawn browser `--radius-xl`.
9. **Pass.** In the Studio, only the drawn browser carries a shadow (`--shadow-lift`); it frames a floating preview. The form cards have hairlines only.
10. **Pass.** Spacing comes from tokens, and the cards share `--space-7` padding.
11. **Pass.** The sidebar groups are labelled and short. The form reads as four or five cards, not one long sheet.
12. **Pass.** Icons are lucide. The way back is an arrow, mirrored in RTL. The widget's send and chevron icons are line SVGs built node by node.
13. **Pass.** The open agent's row is in the strong weight, and the way back is muted. The active row keeps its notch.
14. **Pass, with notes.** The grouped workspace column is about 52 px taller than a 720 px window, so it scrolls to the active row there. The notch motion test now runs at 1280×800, so the notch is the only thing moving. 1440×900 and 1211×908 both read well. At 1280×720 (the RTL shot), the launcher sits under the fold and is reached by scrolling.
15. **Pass.** In RTL:
    - the sidebar is on the right, and the back arrow points right;
    - the widget's turquoise wash starts on the right;
    - the send arrow is mirrored.
16. **Pass.** The new copy has Arabic for every key: «كل الوكلاء», «البناء», «النشر», «المتابعة», «العملاء», «المبيعات», «اللون الثاني», «جرّبها على صفحة أخرى».
17. **Pass.** The empty, loading and error states are unchanged from p48-3, and they are re-shot with the new sidebar.
18. **Pass.** The sub-rows and the theme and layout cards have visible focus rings. The `web-chat-focus` shot still shows the ring. The widget gives a visible outline to its close, send, launcher and suggestion controls.
19. **Pass.** The motion uses `--duration-*` and `--ease-*` tokens in the Studio CSS. The widget's opening and its typing dots stop under `prefers-reduced-motion`.

## Baselines

The sidebar is on every screen, so every Studio baseline was refreshed in this PR. That includes the drift already on main, described in the p48-3 review. The eight `channels-create` shots still fail on main and here: their "Connect a channel" button no longer exists.
