# p29-2: page changes without a white flash (measured)

Eyad, 2026-12-13: "the page flashes white between tabs, then opens in the wrong place."

## How it was measured

`apps/studio/tests/motion-navigation.spec.ts` (Playwright, the production build):
- clicks Team, then Settings, then Workspaces, then Agents in the column, in light and dark;
- scrolls the content first, so a page that keeps the old position shows it;
- delays every script after the first load by 300 ms, the way production fetches each screen's code;
- records every animation frame from each click until the page settles.

Per frame it records:
- whether the column is on the page;
- whether it is the same element as before the click (a remount if not);
- the content's opacity;
- where the content is scrolled.

It also takes five screenshots right after the first click.

## Results

Definitions:
- **blank:** a frame with no column.
- **see-through:** a frame where the content's opacity is under 0.99.
- **column kept:** the column is the same element in every frame.

| Theme | Code | Click | Frames | Blank | See-through | Column kept | Opens at scroll |
|---|---|---|---|---|---|---|---|
| light | before | Team | 30 | 0 | 26 | no | 0 |
| light | before | Settings | 27 | 0 | 27 | no | 0 |
| light | before | Workspaces | 27 | 0 | 27 | no | 0 |
| light | before | Agents | 27 | 0 | 27 | no | 0 |
| light | after | Team | 55 | 0 | 0 | yes | 0 |
| light | after | Settings | 27 | 0 | 0 | yes | 0 |
| light | after | Workspaces | 27 | 0 | 0 | yes | 0 |
| light | after | Agents | 27 | 0 | 0 | yes | 0 |
| dark | before | Team | 29 | 0 | 26 | no | 0 |
| dark | before | Settings | 27 | 0 | 27 | no | 0 |
| dark | before | Workspaces | 27 | 0 | 27 | no | 0 |
| dark | before | Agents | 26 | 0 | 26 | no | 0 |
| dark | after | Team | 52 | 0 | 0 | yes | 0 |
| dark | after | Settings | 26 | 0 | 0 | yes | 0 |
| dark | after | Workspaces | 26 | 0 | 0 | yes | 0 |
| dark | after | Agents | 27 | 0 | 0 | yes | 0 |

The frames from the first click are in `p29-2-navigation-frames.png`:
- **Top row, before:** the whole page is empty for the first five frames, column included. That is the white flash.
- **Bottom row, after:** the column and the new page are there from the first frame.

## Causes (measured, not guessed)

1. **Every page rendered its own `AppShell`.** Each navigation therefore unmounted the whole frame (the column and the canvas) and mounted a new one: "column kept" was `no` on every click.
2. **A screen whose code was still loading suspended above the frame.** The root `<Suspense fallback={null}>` then blanked the page, column included, until the chunk arrived (the top row of frames).
3. **The new screen faded in from opacity 0.** `wk-screen-enter` and `wk-section-enter` together left the content see-through for about 26 frames after each click: the canvas showing through, which reads as white in light.
4. **`html` and `body` had no background.** Before the app mounts, the page is the browser's white.

## Fixes

1. `/w/$workspaceId` renders `WorkspaceFrame` once: the column and the canvas, with the page in an `<Outlet>`. `AppShell` inside it draws only the content. Build's full-screen mode hides the column through a small store instead of unmounting the frame.
2. The `Suspense` boundary for a page is inside the frame, and its fallback is a page skeleton. Every workspace screen's code is fetched in the browser's idle time once the frame is up (`preloadScreens`), and on hover (`defaultPreload: "intent"`).
3. The screen rises into place without fading: `wk-screen-enter` is a `--motion-rise-screen` translate over `--duration-slower`, and `none` with reduced motion. The second, nested page animation is gone.
4. `html, body { background: var(--bg-canvas) }`. `index.html` already pins the theme before the first paint.

The scroll position was already correct (each new page opens at the top: 0 in every row), and it stays so.
