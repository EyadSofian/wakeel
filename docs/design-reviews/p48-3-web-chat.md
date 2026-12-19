# Design review: p48-3 Agent → Web chat (ADR-124 §3)

Screens: `web-chat` (default, empty, loading, error, rtl), `web-chat-popups` (default, rtl), `web-chat-focus`, `web-chat-chat` (default, rtl), `web-chat-install` (default, rtl), `web-chat-draft` (default, rtl). Light and dark, 1280 and 1440. 59 shots in `apps/studio/.shots/web-chat*/`, baselines in `apps/studio/tests/__baselines__/web-chat-*`.

## First pass: what failed and what changed

| # | Fail | Fix |
|---|---|---|
| 7 | The preview's Popup and Chat switch drew its two labels on top of each other. The class name `wk-segmented` already existed with a fixed-width rule. | Renamed it to `wk-webchat__switch`. Both labels now fit. |
| 4 | In dark, the preview frame was a bright white block, because the preview page painted its own light background and the frame's colour scheme did not match the Studio's. | The page is transparent and declares `color-scheme: light dark`. The frame now shows the `--bg-subtle` token in both themes. |
| 4 | In the dark chat shot, the widget's text box took the system's dark control colours. | The widget now sets its own field colours. This also protects real sites that use a dark colour scheme. |
| 15 | In the AI review dialog, an Arabic proposal sat far from its checkbox, because the line stretched to the full width. | The lines shrink to their text (`items-start`). Arabic now sits beside the checkbox, as in the RTL shot. |
| 14 | The frame was taller than a 1280×800 window, so the launcher was cut off. | The frame is `min(700 px, 100dvh − 360 px)`, at least 500 px, using new size tokens. The launcher and the open chat now fit at 1440×900. At 1280×800, the bottom of the open chat's input still touches the edge. |
| 14 | The line saying how many popups show on the page fell below the fold. | Moved it above the frame. |
| 18 | No shot had keyboard focus. | Added `web-chat-focus`. It tabs to the first popup row, and the ring shows. |

## Second pass: the checklist

1. **Pass.** The accent appears only on:
   - the active tab;
   - the one primary action in each view (Save changes, Add popup, Add n popups, Add web chat);
   - the focus ring.

   The widget's own colour in the preview is the customer's setting, not Studio chrome.
2. **Pass.** There is no gradient, glow or blur. The dialog keeps the shared scrim (ADR-033).
3. **Pass.** Status tones appear only on status:
   - "Set up" (success) on the identity badge;
   - "Needs a fix" (error) on a popup row that failed to save;
   - the conflict banner (warning).
4. **Pass.** The dark shots keep the light theme's hierarchy: the surface, the hairline list, then the subtle frame. After the fix, the frame is not inverted white.
5. **Pass.** The copy uses only the three weights and the token sizes. The catalogue test now rejects the shouted "CSS" and "HMAC" in prose. Code identifiers in code blocks keep their case.
6. **Pass.** Every label is in sentence case: "Save changes", "Draft with AI", "Show on addresses containing".
7. **Pass.** Nothing overlaps after fix 1. Long popup text in a row ends with an ellipsis at a whole character and keeps `dir="auto"`. The snippet scrolls sideways inside its code block.
8. **Pass.** The radii follow the hierarchy:
   - controls: `--radius-sm`;
   - the popup list and the preview frame: `--radius-lg`;
   - the dialog: the shared Dialog.
9. **Pass.** Only the dialog and the widget's own launcher and popup inside the preview have shadows, and those float.
10. **Pass.** All spacing comes from `--space-*` tokens. Every field pair uses the same `wk-webchat__pair` grid gaps.
11. **Pass.** The popups are one bordered list with dividers, not a grid of cards.
12. **Pass.** Every icon is from Lucide at `size-icon` with stroke 1.5. There are no emoji. The widget's launcher is its drawn chat icon.
13. **Pass.** The active tab is underlined, the open popup row is shaded `--bg-subtle`, and Save changes is the one filled button. While it is disabled, the line beside it reads "All changes saved".
14. **Pass, with one note.** At 1440×900 the form and the preview fit side by side, and the move, duplicate and delete buttons are full compact-control size. At 1280×800, the open chat's input touches the frame's bottom edge. It is still readable and the frame scrolls, so this is noted, not hidden.
15. **Pass.** The RTL shots are correct:
   - the column is on the right;
   - Arabic popups are right-aligned with `{{course}}` filled as «هذه الدورة» and bold;
   - the mixed `ORD-2026-45123` line keeps its order;
   - addresses and code are LTR;
   - the counts use Arabic plural forms.
16. **Pass.**
   - Names follow §3, for example "Web chat" and "Customize" on the Channels card.
   - Every error from the API shows its title and fix through ProblemBanner.
   - The two new codes, `popup_draft_no_pages` and `popup_draft_failed`, have Arabic copy.
   - A field error says "Check this field." on the field itself.
17. **Pass.** These states are all designed:
   - empty: no web chat yet, with one action;
   - no popups: an empty state with Add popup and Draft with AI;
   - loading: skeleton rows, plus a skeleton the size of the frame;
   - error: the shared problem banner;
   - long content: thirty popups at most, a scrolling list, long text cut with an ellipsis.
18. **Pass.** `web-chat-focus` shows the accent ring on the first popup row.
19. **Second pass.** Beside Linear or Figma, the weakest element is the preview's page controls: three fields above the frame push the widget down. I leave them, because trying the targeting rules is the reason the preview exists. Folding them into one line is a follow-up if Eyad wants it.

## Not reviewed

- No motion recording (`pnpm studio:motion`). The screen adds no animation of its own. The widget's popup entrance is the widget's, unchanged from #353, and is off under reduced motion.
- No narrow-window shot. The CSS stacks the preview under the form below 1024 px and turns field pairs into one column below 640 px, but no shot covers this.

## Baselines of other screens

The new "Web chat" row is in the agent column. The whole shots project ran with this branch: 1392 passed, plus 8 `channels-create` failures that predate this work, since the "Connect a channel" button it clicks no longer exists on `main`.

A forced refresh (`--update-snapshots=all`) rewrote 806 baselines, and 760 of them differ by more than 0.1 % of pixels. That includes screens with no agent column at all, such as Agency (2.4 %) and the account menu. So the baselines on `main` have drifted for reasons outside this change. I kept only the new `web-chat-*` baselines; a full refresh belongs in its own PR.
