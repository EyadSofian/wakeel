# ADR-065 — Wakeelk dashboard shell direction

Status: accepted for implementation by the user's explicit dashboard direction, 2026-11-30. This supersedes the older shell typography, rail dimensions and Lucide-only identity rules in ADR-017/054 and design-system sections 2.2, 2.3 and 5.1 for this scoped rollout. It does not change runtime architecture, contracts or authorization.

## Direction

The shell uses a slim, dark navigation spine in both themes, balanced by opaque neutral work surfaces. Turquoise is the principal action/selection signal. Orange is a limited accent for draft composition, accompanied by text. Both themes derive their work surfaces from semantic tokens; neither uses a blanket inversion filter.

- Rail: 72px, full window height; 44px targets, 24px custom glyphs. Brand mark uses approved repository artwork. Workspace home and settings remain available; bot destinations are contextual to an open bot. No inert buttons masquerade as navigation.
- Selection: tinted turquoise inset tile, inset border, a 3px edge marker and `aria-current=page`. Focus has a separate visible outline. Tooltip labels appear on hover/focus; accessible link names do not depend on tooltips.
- Header: 64px, opaque surface, concise Wakeelk wordmark, existing workspace/breadcrumb context and existing actions. The canvas, resource panel and inspector retain their application roles.
- Type: self-hosted Plus Jakarta Sans 400/500/600 for English, IBM Plex Sans Arabic for Arabic and existing IBM Plex Mono for code. The shared font foundation is inherited by other surfaces as well; no authentication layout redesign is included.
- Icons: original 24-unit SVG path family in `packages/ui/src/components/WakeelkIcon.tsx`, consistent 1.65 stroke and rounded joins. Initial migration covers navigation, workspace table/actions and theme control. Existing editor/tool icons remain until their own scoped migration; they do not define the new shell identity.
- Composition: one workspace overview band, one operational bot table. Counts use the returned bot list and are labelled "bots shown": the existing query returns one cursor page, not a server-wide total. Loading/error data stays unknown. Unsupported conversations/last-published placeholder columns are removed rather than filled with fabricated telemetry.
- Motion: shared 80/120/160/200/240ms tokens; section entry uses 200ms and at most 8px travel. Hover/selection uses color/border/opacity; existing panel/dialog motion continues through shared motion tokens. Reduced motion eliminates travel/scale and uses short state changes. The editor is never keyed/remounted to manufacture transitions. No new looping animation, gradient, glow, blur or decorative tilt.

## First implementation scope

Reusable `dashboard.css`, shell tokens, WakeelkIcon, LeftRail, TopBar, AppShell, WorkspaceOverview and workspace home table presentation. Preserve API calls, permissions, dialogs, routes, canvas commands and emulator execution. No analytics backend, new navigation destinations, model calls, database changes or production deployment.

## Verification

Use focused Studio/UI typechecks and unit tests; the existing canvas/emulator browser journeys; real local navigation checks with keyboard focus, both themes and RTL content; home screenshot states at 1280/1440; normal/reduced motion and a review under `docs/design-reviews`. Retain the onboarding baseline's Windows aggregate-check limitations unless a fresh run establishes a different result. Validate shell contrast independently from the existing content contrast set.
