# ADR-076 — Public marketing site (`apps/marketing`)

**Status:** proposed (2026-12-01). Needs Eyad's review before merge or any deployment.

## Context

`wakeelk.org` has no public product site. The owner's brief (Wakeelk master coding-agent brief, 2026-12-01) asks for a product website with the breadth of a large agent-platform site, an original identity, a draggable rope-logo hero, a two-plan pricing section with a page-turn switch, an integrations directory with truthful status, and a legal centre good enough for a merchant-of-record domain review.

The repository has two front-ends: `apps/studio` (signed-in workbench, React 19 + Vite) and `apps/demo` (shareable chat page, ADR-061). Neither should host public marketing copy: Studio is behind auth and the demo is a single tokenised page. The design system (`docs/05-design-system.md`) is written for a dense tool, so a public page needs a few values the system does not have (display type sizes, section spacing, two deliberate motion exceptions).

## Options

1. **New framework (Next.js, Astro).** Good SEO defaults, but a new framework, a new build model and new dependencies to licence-check and maintain.
2. **Pages inside Studio.** Couples public copy to auth and the tenant bundle; client-rendered only; bad for SEO.
3. **New `apps/marketing` workspace on the installed stack (recommended).** React 19 + Vite 8 + Motion 14, already used and licence-checked. Each route is rendered to static HTML at build time with `react-dom/server`, then hydrated. It is a multi-page site: links are plain anchors, every URL is a real HTML file, and JavaScript only adds behaviour (menus, hero, pricing switch, integration search).

## Decision (proposed)

- `apps/marketing` (`@wakeel/marketing`) is a static, pre-rendered multi-page site. `vite build` builds the client; `vite build --ssr` builds a render entry; `scripts/prerender.ts` writes `dist/<route>/index.html`, `sitemap.xml` and `robots.txt`.
- It imports only `@wakeel/config` (brand metadata) and `@wakeel/ui/tokens.css` (tokens). It never imports tenant runtime, auth, database or API code, and it makes no API calls.
- **Publication gate.** The build has two modes. `preview` (default) adds `noindex` to every page, a `Disallow: /` robots file and a visible "preview" notice on legal drafts. `production` fails the build while any field in `src/content/commercial.ts` marked as owner-required is unset (legal operator name, approved legal texts, approved plan features, checkout provider). Nothing in this ADR deploys the site.
- **Marketing tokens.** `apps/marketing/src/styles/marketing-tokens.css` adds only what a public page needs and the tool does not: display type sizes (32–72 px, fluid with `clamp`), section spacing (64–160 px) and a content width of 1200 px. Colours, radii, fonts and shadows come from `packages/ui/src/tokens.css` unchanged. The `tokens-only` lint scope is extended to `apps/marketing` so raw colours stay out of components.
- **Motion exceptions** (`apps/marketing/src/motion.ts`, the only place marketing motion values live):
  - Pricing page turn: spring `duration 0.8 s, bounce 0.2`; button label swap `0.5 s, bounce 0.3`; press scale `0.98`. These exceed the design system's `bounce ≤ 0.10` rule. They are kept because the owner asked for this interaction exactly; they apply only to the pricing section.
  - Hero pendulum: a physics simulation (gravity, damping, drag velocity) driven by `requestAnimationFrame`. Its constants live in `motion.ts`. It has a slow idle sway, which is a looping animation; it stops when the hero is off-screen, the tab is hidden, or the visitor prefers reduced motion.
  - `prefers-reduced-motion: reduce` makes both instant and static.
- **Language.** English only in this task. Arabic appears only inside sample conversations (with `dir="rtl"`). An Arabic site needs an approved Arabic copy set and typography review; the route and content structure keeps copy in `src/content/` so a translation can be added without touching components.
- **Product truth.** Every capability statement is backed by an entry in `docs/marketing/feature-claims.md` and its typed mirror `src/content/claims.ts`. Pages render capability text from that registry.

## Consequences

- One more workspace in `pnpm check` (typecheck + unit tests) and in `pnpm licences`. No new third-party dependency: every package it uses is already in the lockfile.
- Deployment, a contact-form backend, analytics, checkout and the Arabic site each need their own approved task. Until then the contact path is a `mailto:` link and the pricing CTAs lead to the contact page.
- The pricing and hero motion exceptions are scoped to marketing and do not change Studio rules.

## Amendment, 2026-12-01 (owner review of the first preview)

- **Hero.** The hero is a full-bleed stage, like the owner's reference video: the whole first screen is colour-blocked (brand orange, turquoise, ink, off-white) with large uppercase phrases in the brand sans at 700 (Plus Jakarta Sans since ADR-065 on `main`; IBM Plex Sans Arabic for Arabic), the mark hanging from the top edge on a rope, and the H1 and calls to action in a bar at the bottom. This is a scoped exception to design system §1 (no decorative colour, no all-caps); it applies only to `.mk-hero`.
- **Logos.** Integrations show each platform's own mark (66 SVGs from Simple Icons, LobeHub Icons, svgl and respond.io's site), sanitised and listed with source and licence in `apps/marketing/src/content/logos.json`. Vendor logos are excluded from Biome (`apps/marketing/public/logos`) because they are third-party files shown as images.
- **Statuses.** The directory uses "Ready to use", "API connection" and "Added on request"; no "Planned" or "Not supported" labels (docs/marketing/feature-claims.md).
- **Photos.** Six illustrative photos were generated once with `gpt-image-2` by `scripts/generate-images.ts` (opt-in, capped, key from the environment only).
- **Product screenshots.** Real Studio screens from the shots project with `MARKETING_SAMPLE_NAMES=1`, an opt-in switch that swaps the pilot customer's and a real person's names for synthetic ones before the shot.

## Amendment, 2026-12-01 (second owner review)

- **Two languages.** English at `/`, Arabic at `/ar/` (right to left), 44 pages each. Content modules have Arabic twins under `apps/marketing/src/content/ar/`; interface copy is in `strings.ts` and page copy in `pages.ts`, both typed so the Arabic shape must match the English one. Each page links its twin with `hreflang`. Policy drafts stay English-only on the Arabic site and say so. This replaces "English only" above.
- **Hero.** The rope is anchored above the hero (`--mk-anchor-offset`), so it enters from the top edge at an angle like the reference, and a normal throw clears the phrase. Before this, the clear angle was about 71° of a 78° maximum, so most throws stalled half-wiped. Swings are limited to a little past the clear angle so the mark stays near the screen. Phrases now name concrete situations (WhatsApp, after-hours leads, Arabic questions, why the bot answered).
- **Pricing.** Removed a CSS fallback that set the turned state as soon as "Annual" was chosen; Motion then read the already-turned value as its start, so the first switch jumped instead of turning. A browser test now checks the first switch is mid-turn after 250 ms.
- **Menus** open on hover (mouse only, with a short intent delay) as well as on click and keyboard.
- **Product overview** is a guided tour that advances on its own while visible, pauses on hover or focus, stops once the visitor picks a tab, has a pause button, and never runs with reduced motion.
- **Imagery.** Seven concept still lifes in the brand palette and six documentary-style photos (second generation run, `gpt-image-2`). Per the owner, photos carry no per-image badge; sections that show them carry one "Photos are illustrative" note.

## Amendment, 2026-12-01 (third owner review)

- **Hero controls.** The hint text and the "Next message" button over the stage are removed. The mark itself is the control: drag or throw it with a pointer; it is a `button`, so Enter or Space shows the next message from the keyboard. The mark is smaller and hangs lower, below the phrase, so it no longer covers the words.
- **Use-case imagery.** People photos are removed. Each use case is drawn as an original vector (`SolutionArt.tsx`: brand-palette shapes, the use case's Lucide icon, a wordless conversation and the marks of the systems it connects to). The "Photos are illustrative" note goes with the photos. Seven concept still lifes remain.
- **Arabic register.** All Arabic copy is Modern Standard Arabic; the colloquial hero phrases and knowledge example were rewritten.
- **Font.** `main` moved the Latin brand face to Plus Jakarta Sans (ADR-065); the hero loads its 700 weight instead of IBM Plex Sans 700.

## Amendment, 2026-12-01 (owner: publish on wakeelk.org and in search)

- **One domain, like other agent platforms.** `wakeelk.org` shows the public site to visitors and search engines; "Log in" goes to `/sign-in` and the Studio, on the same domain. The Studio's Caddy forwards the site's paths to the `wakeelk-site` service on the private network and serves `/` from the Studio only when the request carries the session cookie (`__Secure-wakeel.session_token`). No DNS, OAuth callback or cookie change was needed. The site's built files moved to `/site-assets/` because the Studio owns `/assets/`.
- **Indexing.** The production build no longer waits for the owner decisions in `commercial.ts`; it lists them instead. Policy drafts stay `noindex` and keep their draft notice; pricing CTAs still lead to the contact page, so nothing is sold before those decisions.
- **Deployment.** Railway service `wakeelk-site` (`apps/marketing/Dockerfile`), no public address of its own.
