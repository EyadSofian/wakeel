# Marketing site: implementation plan and status

Owner brief: "Wakeelk — Master coding agent brief" (2026-12-01). Architecture: ADR-076 (proposed). App: `apps/marketing`.

## Status, 2026-12-01

| Milestone | Status | Notes |
|---|---|---|
| 1. Repository audit, sources, claims, architecture | Done | `feature-claims.md`, `reference-inventory-2026-12-01.md`, ADR-076 |
| 2. IA, visual system, assets, header and footer | Done | Mega menus, mobile drawer, footer with every legal link; `asset-sources.md` |
| 3. Homepage and interactive hero | Done | Full-bleed rope hero, guided product tour, 14 sections; English and Arabic |
| 4. Platform, solutions, integrations | Done | 9 feature pages, 6 solution pages, 76-entry directory with logos and 13 detail pages |
| 5. Pricing | Done, pending owner decisions | Page-turn switch; Standard $600 / $6,840 a year; Enterprise by quote |
| 6. Legal drafts, contact flow | Drafts only | Not in effect; `legal-review-notes.md`; contact composes an email (no backend) |
| 7. QA and deployment runbook | QA done; no deployment | See below |

## Routes (88 pre-rendered pages: 44 English, 44 Arabic)

`/`, `/platform/` and 9 feature pages, `/solutions/` and 6 use cases, `/integrations/`, `/integrations/channels/`, `/integrations/llm-providers/` and 13 integration pages, `/pricing/`, `/security/`, `/about/`, `/contact/`, `/legal/` and 5 policies, `404.html`; the same under `/ar/`, right to left. Policy texts are English-only drafts on both.

Not built (no real content yet): docs, blog, guides, changelog, customer stories, careers, community, status. They are not linked.

## Commands

```bash
pnpm --filter @wakeel/marketing dev        # http://127.0.0.1:5180
pnpm --filter @wakeel/marketing build      # preview build: noindex everywhere, robots disallows all
pnpm --filter @wakeel/marketing test       # unit: pricing math, pendulum, registries, assets
pnpm --filter @wakeel/marketing e2e        # browser checks against the built site
pnpm --filter @wakeel/marketing build:production   # refuses while owner decisions are open
```

## Deployment runbook (not executed)

The site is static files in `apps/marketing/dist`. Any static host works. Before deploying to `wakeelk.org`: close the owner decisions in `commercial-decisions.md` and `legal-review-notes.md`, run `build:production`, serve over HTTPS with `index.html` per directory and `404.html`, and add security headers (CSP `default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`). The inline JSON-LD blocks need a CSP hash or nonce. Deployment is its own approved task.

## Open follow-ups

- Owner decisions C1–C10 and L1–L10.
- Vendor brand-guideline check for strict-rule logos before launch.
- Enabling "on request" model providers in `packages/llm` (AI-layer task, ADR).
- Lighthouse and Core Web Vitals on the deployed site (not measured; no deployment).
- Owner review of the Arabic copy and typography (Arabic site built; the policies are not translated).
