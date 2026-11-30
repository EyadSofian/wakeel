# Wakeelk dashboard direction and shell review

Date: 30 November 2026. Scope: the first internal dashboard foundation, authorized directly by the user's direction. [ADR-065](../adr/065-dashboard-shell-direction.md) records the design-system overrides. No visual reference image was attached, so the implementation follows the specified qualities rather than claiming a pixel match to an unseen reference.

## Audit and creative direction

The previous implementation already had reusable shell components, semantic themes, motion tokens, secure existing routes and a real bot table. Its 60px rail used stock Lucide icons and light surface styling; unavailable bot destinations were inert buttons. The 52px header, IBM Plex English type, nearly monochrome home page, decorative row tilt and placeholder analytics columns did not express the requested dashboard direction.

The new direction is a dark navigation spine, a confident turquoise workspace composition and quiet operational surfaces. Typography, original glyphs, proportions and purposeful movement provide identity. No stock illustration, chart invented from nonexistent data, gradient or new animation framework is introduced.

## Implementation direction

1. **Creative direction:** premium through proportion, clarity and repetition. One expressive workspace overview, then the practical bot list. Plus Jakarta Sans 400/500/600 with IBM Plex Sans Arabic and existing Mono for code.
2. **Sidebar:** 72px full-height, dark in both themes, 44px targets and 24-unit custom icons. Approved PNG mark at the top; Home first, bot sections in a separate group when a bot is open, Settings at the bottom. Names are available to assistive technology and in hover/focus tooltips. Short windows scroll the rail; no nonfunctional navigation buttons.
3. **Active state:** turquoise icon on a tinted inset surface, matching border and 3px edge marker. Exact route matching prevents Home and a child destination appearing selected together. `aria-current` and the edge marker supplement color; a separate 2px focus outline identifies keyboard focus.
4. **Motion:** existing shared 80/120/160/200/240ms tokens remain authoritative. Section entrance: 200ms, opacity plus 8px travel; loaded content: 160ms opacity reveal. Hover/selection changes use the same easing and token durations. Existing panel/dialog transitions remain on the shared system. Reduced motion removes travel, scale and section entrances. No key/remount of the canvas or document store is used to animate navigation.
5. **Color:** #2BCFCE owns primary actions, selected navigation and the overview feature surface. #EC4D25 appears as a small labelled draft accent, alongside the existing approved logo. #FAFAFA, #CDCDCF and #939599 anchor neutral content and borders; derived dark neutrals distinguish sidebar, header, canvas and surfaces. Semantic success/error colors retain their operational meanings.
6. **Cards and layout:** the overview is an asymmetric 3:2 split, not a grid of identical cards. One side names the workspace; the other reports counts from the fetched bot list, labelled "bots shown" because the query returns a cursor page rather than a server-wide total. Loading and errors display unknown counts rather than zero. The table keeps Name, Status and Updated; unsupported placeholder metrics are removed. The overview stacks below 900px. No phone acceptance for the full canvas is claimed.
7. **Iconography:** original SVG paths in `WakeelkIcon`, sharing 24-unit geometry, 1.65 stroke, rounded joins, squared loops and paired connection points. The first migration covers navigation, workspace rows/actions and theme controls. Future card/state/table/editor glyphs should extend this family; stock editor utilities are not silently replaced in this slice.
8. **Component architecture:** `AppShell` composes `LeftRail`, `TopBar` and the existing screen/resource/inspector slots. `RailItem` owns link selection/accessibility; `WorkspaceOverview` accepts display data without fetching. Shared `dashboard.css`, color/size tokens and `WakeelkIcon` live in `packages/ui`; `Page` supplies section entrance. Existing permissions, native workspace select, bot dialogs and API queries remain in their original owners.
9. **First scope and rollout:** shell, header, contextual rail, active/focus/hover behavior, overview, bot-table presentation, typography and motion review. Next slices can migrate knowledge/table/conversation page composition and tool/state glyphs using these primitives. Analytics, new backend metrics, editor redesign, billing, authentication layout redesign and deployment are outside this change.

## Iteration evidence

The first visual pass failed: Vite retained the previous stylesheet after a new package CSS export, producing an unstyled rail. A Studio restart fixed its module/style cache; the browser review now asserts the actual 72px rendered width. The next inspection exposed parent-route matching that selected Home alongside a bot section; exact matching and an assertion of one current destination fixed it. A pale overview treatment was then replaced by the final branded turquoise surface to meet the explicit confident-color requirement.

The initial screenshot comparison failed against the former design, as expected; those comparisons were not treated as passing. Home baselines were updated only after inspecting the new composition and state images. A subsequent run compares the new baselines without update mode. Other page baselines were not bulk overwritten.

The first real canvas/emulator selection ran alongside visual updates/reviews: five cases passed and two timed out during creation/initial execution. The final stable sequential run passed all seven cases, with no test retries or relaxed assertions.

## Visual checklist

Review applies to the shell and workspace-home slice under ADR-065; it does not assert completion of the entire application's visual migration.

| # | Result | Evidence |
| --- | --- | --- |
| 1 | PASS | Turquoise is deliberately present in the overview and active/action surfaces under the new user-approved composition rule; node-category colors are unchanged. |
| 2 | PASS | New dashboard CSS adds no gradients, glow or blur; the overview uses a flat brand surface and the table overrides legacy glass/shadow. |
| 3 | PASS | Published/draft counts have explicit labels; existing Live/Draft badges and error semantics retain their meanings. |
| 4 | PASS | Light/dark default and RTL captures preserve the dark spine and turquoise feature; work surfaces and text change through semantic tokens. |
| 5 | PASS | Three font weights; overview display sizes are named tokens, English uses self-hosted Jakarta and Arabic keeps Plex Arabic. |
| 6 | PASS | Workspace overview, Published, In draft, Import bot and New bot use sentence case. |
| 7 | PASS | 1280/1440 default and long Arabic/mixed-name fixtures remain contained; workspace names wrap and bot names retain dir=auto truncation. |
| 8 | PASS | Rail tiles use 10px radius, overview 18px, operational table 14px; shared existing controls retain their hierarchy. |
| 9 | PASS | Static overview/table have borders without drop shadows; tooltip is the new floating surface and uses the existing pop shadow. |
| 10 | PASS | Layout uses existing spacing tokens; rail target and divider positions align consistently across themes. |
| 11 | PASS | One split overview above one dense table; no generic metrics-card grid. |
| 12 | PASS within scope | New shell/home glyphs use one original family with consistent size/stroke in each context; editor/dialog internals retain their previous utilities for later slices. |
| 13 | PASS after iteration | Exactly one current rail link is checked; turquoise marker and primary New bot action are immediately visible. |
| 14 | PASS | Header context stays compact, table columns are useful, and absence of data does not create fabricated charts to fill the remaining workspace. |
| 15 | PASS | RTL and mixed-direction fixtures were captured at both desktop widths in both themes; Arabic glyphs and long workspace names remain legible. |
| 16 | PASS | Existing route/action names and structured API error/fix text remain; no backend error behavior was replaced by cosmetic copy. |
| 17 | PASS | Default, empty, loading, error, RTL, focus and import states are included in the 28 home images; unknown counts stay unknown. |
| 18 | PASS | Focus snapshots show the turquoise outline; motion/browser checks also assert focus outline width on rail links. |
| 19 | PASS after iteration | The initially unstyled rail, duplicate active state and underpowered color composition were identified and corrected; final shell/home images have a consistent type, icon and surface hierarchy. |

## Verification

- Focused Studio/UI typechecks pass; Studio 401/401 unit tests and shared UI 88/88 tests pass. The UI theme test's assertions are unchanged; its Tailwind invocation now uses the Node CLI entry instead of an extensionless Windows shell shim.
- Both screenshot/motion wrapper commands now invoke pnpm's actual lifecycle CLI through Node on Windows. Visual workers are capped at two to leave runtime/browser headroom.
- Home update run: 33 passed (28 home images plus five shared content/auth checks), including both themes at 1280/1440 and all listed states. Final comparison result is recorded below when complete.
- Normal/reduced motion: two targeted dashboard tests pass; 24 unrelated motion cases are excluded by the home screen filter. Measured entrance is 200ms with opacity and 8px travel; reduced entrance is none. Frames and timing JSON are in `apps/studio/.motion/home`; Playwright also records videos.
- Existing contrast check passes all 58 pairs. Additional token contrast: rail icons 8.65:1, active icon 6.37:1, feature text 9.20:1. Focus/selection do not rely on color alone.
- Final live local browser: custom navigation works, one active link is asserted, typography/72px rail are checked, and normal/reduced preferences are inspected. Both themes at both desktop widths render with no horizontal overflow. The final capture records zero page errors and zero console errors in `test-results/onboarding/dashboard/review-final.json`.
- No model calls, publication, production changes, database/schema changes or external messaging were needed.

Final verification: the final 33-case screenshot update passed, followed by a separate 33-case baseline comparison without update mode (all passed). The stable sequential canvas/emulator selection passed all seven cases in 56.3s, including both earlier failures. All 28 final home state images were inspected in a contact sheet, with default, empty, error, focus and RTL images also opened at full size. No application changes were made during the final screenshot/comparison/E2E sequence.

The final focused Studio/UI typechecks pass. `pnpm licences` passes for all 474 installed packages, including the new OFL font. Token-only and no-dynamic-code lint checks pass. The required `pnpm check` was executed and remains red on 827 repository formatting errors, predominantly the existing Windows CRLF/LF mismatch; no repository-wide formatting was performed. The aggregate result is not represented as green.

Artifacts: `apps/studio/.shots/home`, tracked `apps/studio/tests/__baselines__/home-*.png`, `apps/studio/.motion/home`, and ignored `test-results/onboarding/dashboard*.log`. The former onboarding baseline remains historical; this scoped UI work supersedes its old font and shell description.
