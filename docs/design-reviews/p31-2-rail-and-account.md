# Design review: p31-2, the column's brand toggle and the account menu

**Request:** Eyad, 2026-12-13, items 2, 3 and 6:
- remove the Collapse row;
- hovering the logo in the folded column shows expand;
- the column's state persists;
- redesign the weak profile menu;
- the Back Office gets the same treatment.

**Built once, in `packages/ui`:** `FrameBrand` and `FrameAccountMenu`. The Studio and the Back Office each pass their own icons, strings and links, and neither component fetches data.

**Shots:**
- Studio: 575 of 575;
- Back Office: 112 of 112;
- every baseline is refreshed with `--update-snapshots=all`;
- the new `rail-account-shots.spec.ts` covers the menu open, expanded and folded, LTR and RTL, light and dark.

**Behaviour tests:** `rail-account-shots.spec.ts`:
- keyboard: Enter opens; Up, Down, Home and End move through the items; Escape closes and returns to the trigger;
- the theme and the language change from the menu;
- no Back Office entry for a non-administrator (a 403 from `/v1/admin/me`);
- no Collapse row; folding and unfolding keeps focus on the toggle; the choice survives a reload.

**Motion:** `motion-rail.spec.ts` captures the mark crossfading into the expand icon at 0, 40, 80, 120 and 160 ms, LTR and RTL, light and dark (`p31-2/unfold-frames.png`).

**Images:** `p31-2/menu.png`, `unfold-frames.png` and `back-office.png`.

## Pass 1

| # | Check | Result | Evidence |
|---|---|---|---|
| 2 | Decoration | fail | In the first dark folded shot, the chart showed through the menu. A frame probe showed this was a capture taken mid-fade, not real transparency. The spec now waits for the menu's animations to finish, and the panel is opaque (`menu.png`, top right). |
| 17 | States | fail | The Back Office's default shots kept stale baselines, because the footer change fell under the diff threshold. Every baseline is now refreshed. |

## Pass 2

| # | Check | Result | Evidence |
|---|---|---|---|
| 1 | Accent | pass | Turquoise appears only on focus rings and the current row. Sign out uses the error colour, as a destructive action. |
| 2 | Decoration | pass | The panel is a surface with a hairline. It floats, so it has `--shadow-pop`. The segmented thumb has no shadow. |
| 5 | Weights and sizes | pass | Items are `--size-control` high, segments `--size-control-sm`, and the head avatar `--size-tile-lg`. All are tokens. |
| 6 | Sentence case | pass | "Account security", "Back Office", "Sign out", "Expand the sidebar". |
| 7 | Truncation | pass | Name and email ellipsize. The email is `dir="ltr"`, so an Arabic page shows it the right way round. |
| 9 | Shadows | pass | Only the floating panel has a shadow. |
| 12 | Icons | pass | Phosphor in the Studio and lucide in the Back Office, each app's own set. The panel icon mirrors in RTL. |
| 13 | Primary action | pass | The menu has no filled button. Sign out comes last and is set apart by a divider. |
| 15 | RTL | pass | The folded menu opens to the left of the column, the expanded one opens from the right edge, and the arrows mirror (`menu.png`, bottom row). |
| 16 | Names and copy | pass | Every string is in en and ar in both apps. The Back Office catalogue test passes, and the two strings it no longer uses are removed. |
| 17 | States | pass | The Back Office entry is hidden from non-administrators, tested with a 403. An administrator who still needs two-step verification also sees it, and the Back Office then tells them what to do. |
| 18 | Focus | pass | The menu takes focus on its first item, Escape returns to the trigger, and focus follows the column toggle across fold and unfold. |
| 19 | Weakest element | pass | The fold button appears only while the column is hovered or focused (always on touch screens). It is in the tab order at all times. |

## Seven gates

| Gate | Score | Evidence |
|---|---|---|
| Enterprise quality | 9 | 687 of 687 shots, 4 behaviour tests and 4 motion runs. |
| Best practices | 9 | It is a WAI-ARIA menu (`menuitem` and `menuitemradio` with `aria-checked`, a `group` per section). The trigger has `aria-haspopup` and `aria-expanded`. Reduced motion shortens the crossfade through the duration tokens. |
| Performance | 9 | One `/v1/admin/me` request per session, cached for five minutes. The crossfade animates only opacity. |
| Security | 9 | The Back Office entry is only a link. `/v1/admin/me` answers 403 to everyone else, and every Back Office request is checked again on the server. Sign out uses the existing CSRF-protected route. |
| DRY | 9 | One brand toggle and one menu serve both apps. The Studio's ad-hoc menu, the Back Office's preference rows and its static person card are gone. |
| Clean code | 9 | Doc comments on both components. The Collapse row and its two caret icons are removed. |
| Shared components and design | 9 | Tokens only. The column width tokens are unchanged. |
