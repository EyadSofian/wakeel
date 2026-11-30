# ADR-066 — Wakeelk authentication visual direction and its prerequisites

Status: **accepted for implementation**, by Eyad's explicit written direction of 2026-11-30 ("Wakeelk — Complete Authentication & Identity Release"), which answered all four questions below and authorised the full module. Supersedes design system §5.14 for the authentication routes only; ADR-017, ADR-033, ADR-054 and ADR-065 stand everywhere else. No runtime architecture, contract or authorization model changes.

Raised by the executor from the "Wakeelk Authentication Module" brief and the `apps/studio/public/auth` handoff package · Decision owner: Eyad

## Decisions taken

| Question | Decision | Effect |
|---|---|---|
| B5 — the split-screen direction | Accepted, scoped to the auth routes | Implemented in WP2 |
| B1 — no logo vector | Use the approved master unaltered; publish an optimised derivative at display resolution; keep the master unchanged; the missing vector is reported, not a blocker | `wakeelk-mark-320.png`, 435 KB → 43.7 KB. Vector still outstanding |
| B2 — no i18n | Build application-wide i18n, migrate auth now and other modules incrementally | Implemented in WP3 |
| B3, B4 — OAuth, reset, remember me | Implement for real; a missing external credential is BLOCKED, never a fake control | WP4–WP6 |

## Context

Eyad supplied an approved Login design screenshot, an asset package at `apps/studio/public/auth`, and a written brief requiring a premium split-screen authentication experience across the whole auth module.

The brief conflicts with four accepted documents, and depends on five subsystems that do not exist in this repository. CLAUDE.md §3 forbids changing architecture, contracts, tokens or an accepted design direction silently, and §9 forbids a "temporary" workaround. CLAUDE.md §10 requires a specific question with a recommended answer. This ADR is that question.

Nothing in `apps/studio/src/routes/auth` has been modified. The audit below is read-only.

## What exists today

| Area | Current state | Source |
|---|---|---|
| Auth routes | `/sign-in`, `/sign-up`, `/new`, `/invite/$token` only | `apps/studio/src/router.tsx` |
| Auth layout | `AuthLayout` — two halves, form on the start side, a static Studio still on the end side | `apps/studio/src/routes/auth/AuthLayout.tsx` |
| Accepted auth design | Design system §5.14, derived from ADR-017 | `docs/05-design-system.md:466` |
| Auth backend | better-auth, `emailAndPassword` only; `requireEmailVerification: false` | `packages/auth/src/auth.ts` |
| Auth service surface | `signUp`, `signIn`, `signOut`, `getSession`, `verifyCsrf` | `packages/auth/src/auth.ts` |
| API routes | `POST /v1/auth/sign-up`, `/sign-in`, `/sign-out` | `apps/api/src/routes/auth.ts` |
| Sign-in contract | `SignInRequest` is a `z.strictObject` of email + password | `packages/contracts/src/platform.ts:68` |
| Brand palette | `--brand-turquoise #2bcfce`, `--brand-orange #ec4d25`, off-white, grays | `packages/ui/src/tokens.css:11` |
| Fonts | Plus Jakarta Sans, IBM Plex Sans Arabic, IBM Plex Mono, self-hosted | `packages/ui/src/fonts.css` (ADR-065) |
| Brand assets | `wakeelk-mark.png`, `wakeelk-logo.png`, `wakeelk-favicon.png` — all PNG, all with a real alpha channel | `apps/studio/public/brand` |
| Internationalisation | **None.** No i18n dependency, no catalogue, no locale switcher. "RTL" in this codebase means Arabic *content* in an English UI, rendered with `dir="auto"` | `apps/studio/tests/shots.spec.ts`, design system §11 |

The brand palette and both font families the brief asks for are already tokenised and self-hosted, so the typography and colour foundation of the brief needs no new work.

## Blockers — the brief cannot be completed as written

### B1 — The official W logo does not exist as an SVG (blocks acceptance gate 1)

The brief §5 and acceptance gate 1 require "the official W SVG, used unchanged", and the handoff `CONTENT.md` says it "must be loaded from existing repository `public/brand`". There is **no SVG anywhere in the repository** except the two supplied social icons. `public/brand` holds three PNGs.

Decoding the alpha channel of `wakeelk-mark.png` confirms it is a usable transparent master: 1000×600, RGBA, 53.6% fully transparent pixels, transparent corners, content bounding box 920×476 (aspect ratio 1.933). It renders correctly on the dark teal panel. It is, however, **435 KB** — unreasonably heavy for a mark displayed at roughly 44 px on the page whose LCP the brief puts a 2.5 s budget on.

The brief forbids tracing, approximating or recreating the mark, and forbids picking arbitrarily when the authoritative asset is ambiguous. Both prohibitions are correct and I am following them.

**Recommendation:** use `wakeelk-mark.png` unchanged, with explicit `width`/`height` to prevent layout shift. Separately, ask the brand owner for (a) the real vector master, and (b) failing that, authorisation to publish a byte-optimised raster derivative at display resolution. A derivative that only re-encodes and rescales the approved artwork is asset optimisation, not logo recreation — but it is the brand owner's call, so I have not made it.

### B2 — There is no internationalisation system (blocks brief §10 and §20)

The brief requires a language switcher, a fully Arabic interface, Arabic screenshots, and "use the existing translation system". No such system exists. Design system §11 and CLAUDE.md §11 define Arabic as a *content and correctness* gate — Arabic data inside an English UI, checked with the `rtl.ts` fixtures — not as a UI locale.

Introducing one is a platform-wide architectural change: a dependency, a catalogue format, a locale persistence and negotiation rule, a document `dir`/`lang` strategy, and the migration of every existing screen. Adding it for the auth module alone would produce an application that switches to Arabic on the login page and back to English on the dashboard.

**Recommendation:** split it. Ship the auth redesign in English, with the `content.json` Arabic strings committed as the first catalogue entries but not yet wired to a switcher. Raise Studio-wide i18n as its own ADR and phase. If a switcher must appear on the login screen in this phase, say so and I will scope the full subsystem — but it is a phase of work, not a control.

### B3 — Google and Apple sign-in are not configured (blocks brief §11)

`betterAuth()` is constructed with `emailAndPassword` only. There is no `socialProviders` block, no OAuth callback route, no client-id configuration, and no provider column handling beyond better-auth's `accounts` table.

The brief itself resolves this: "Do not invent working OAuth functionality… Do not show an enabled button that silently fails… If provider implementation requires external credentials or production configuration, do not modify those settings without authorization."

**Recommendation:** do not render the Google and Apple buttons in this phase. A disabled or decorative button is a dead control, which brief §18 also forbids. Adding real OAuth needs Google and Apple developer credentials, a redirect-URI allowlist, PKCE and state validation, and account-linking rules against the existing `accounts` table — a security-reviewed task of its own, and a 🔒 one.

I also checked the supplied icons: `google-g.svg` is a faithful four-colour G and `apple-mark.svg` uses `currentColor`. Google's brand guidelines require their G on a white or specified surface and forbid recolouring; an icon-only button also has to meet Google's button requirements. Both need brand-guideline sign-off before they ship, which is a second reason not to ship them now.

### B4 — "Forgot password?" has no destination, and "Remember me" has no contract

There is no password-reset route, no `sendResetPassword` handler, and no reset-token storage path in use. `SignInRequest` is a `z.strictObject`, so a `rememberMe` field is rejected by validation, and the session is a fixed 7 days (`SESSION_DAYS`).

**Recommendation:** omit both controls in this phase rather than render links to nothing. Password reset needs an email transport decision (none is configured), token lifetime and single-use rules, and enumeration-safe responses — its own ADR and a 🔒 task. "Remember me" needs a contract change plus a session-lifetime decision.

### B5 — The visual direction contradicts the accepted design system

| Brief asks for | Accepted rule |
|---|---|
| Decorative full-viewport artwork behind the shell | Design system §1: "Never: decorative gradients, glows, decorative colour" |
| Gradient primary button (per the screenshot) | Same |
| Glass/translucent panel treatment | ADR-033 limits glass to *floating* surfaces; ADR-054 disabled the ambient backdrop tokens |
| Orange as a co-equal accent in the artwork | ADR-054: "turquoise remains the primary action colour", orange is a *selective* accent |
| Split screen with a branding/marketing panel | §5.14: end side is a static still of what the Studio builds, not a marketing panel |

ADR-065 explicitly scoped itself to the shell and states "no authentication layout redesign is included", so this ADR is the intended place to decide it.

**Recommendation:** accept the new direction as a deliberate, scoped supersession of §5.14 for the auth module only — the same pattern ADR-065 used for the shell — subject to the constraints in the next section. The auth screen is the one unauthenticated, marketing-adjacent surface in the product; a different rule for it is defensible. The dashboard rules stay as they are.

## Proposed direction, if approved

Scoped to `/sign-in`, `/sign-up`, `/new` and `/invite/$token`. Supersedes design system §5.14 for those routes only.

- **Composition.** One full-viewport artwork layer behind a large rounded shell. The left panel is a window onto that same single layer at full saturation; the page behind it shows the same layer dimmed and desaturated through tokenised overlays. One asset, one position — this is how the brief's "continuity" requirement is met without shipping two images that must be kept aligned. The artwork layer is `aria-hidden` and `pointer-events: none`.
- **Artwork.** `wakeelk-auth-artwork.webp`, 66 KB, already the right format and weight. The 1.3 MB master PNG is not shipped to clients. The 2.0 MB reference screenshot is not shipped to clients and should move out of `public/` so the build cannot serve it.
- **Brand lockup.** `wakeelk-mark.png` unchanged, plus وكيلك and Wakeelk as real DOM text. The bilingual lockup is the single deliberate exception to one-language-per-screen.
- **Surfaces.** Near-opaque form panel, one hairline border, one soft shadow. No backdrop blur, no glow, no nested elevation. Depth comes from the artwork behind the shell, not from effects on the shell.
- **Colour.** Tokens only, from the existing palette. Turquoise is the action colour; the primary button is flat `--accent`, not the screenshot's gradient. Orange appears only inside the artwork and as the short rule beneath the headings. Body text uses `--text-secondary`, never raw `#939599`, so contrast is a token property and `pnpm ui:contrast` stays meaningful.
- **Themes.** Both themes share layout, type, spacing and geometry, and differ in surface, border, shadow and the artwork's overlay treatment. The artwork is never inverted or filtered per theme beyond a tokenised overlay.
- **Motion.** Existing tokens in `packages/ui/src/motion.ts` only. No looping decoration. `prefers-reduced-motion` removes travel.
- **Components.** `AuthLayout` is rewritten in place and keeps its current single responsibility; `AuthBackground`, `AuthBrandPanel` and `AuthFormPanel` are added beside it only if they earn their place. Existing `Field`, `Input`, `Button` and `ProblemBanner` primitives are reused as-is — no parallel form system. `Input` gains a show/hide password affordance if and only if that is useful beyond auth.
- **Out of scope.** No change to `packages/auth`, `apps/api/src/routes/auth.ts`, session handling, CSRF, the rate limiter, or `SignInRequest`. The redesign is presentational.

## Consequences

**If approved as proposed:** the login screen matches the approved composition and brand; four controls in the reference (language, Google, Apple, forgot password) are absent until their subsystems exist, so the delivered screen is visibly simpler than the screenshot. That gap is reported, not hidden.

**If the brief is required in full:** this becomes four more phases — i18n, OAuth, password reset, and a brand vector handoff — three of which touch authentication security and are 🔒 tasks. The visual work cannot honestly be called done before them.

**If rejected:** §5.14 stands, the handoff package is archived out of `public/`, and the current `AuthLayout` is unchanged.

## Questions for Eyad

1. **B5** — approve the split-screen direction as a scoped supersession of §5.14, as ADR-065 did for the shell? (Recommended: yes.)
2. **B1** — is there a vector master for the W mark? If not, may I publish an optimised raster derivative at display resolution? (Recommended: supply the vector; it is the only thing that satisfies the brief's own acceptance gate.)
3. **B2** — ship this phase in English, with the Arabic strings committed but not yet switchable? (Recommended: yes.)
4. **B3, B4** — omit Google, Apple, forgot-password and remember-me until their subsystems exist? (Recommended: yes — the brief forbids dead controls, and these are security-reviewed tasks.)

---

## Revision, 2026-11-30 — providers, and where MFA stands

### Apple out, GitHub in

Accepted by the owner: there is no Apple Developer Program membership, so Apple Sign-In leaves this release and GitHub replaces it. Supported methods are email and password, Google, and GitHub. The Apple icon asset is deleted rather than left in the tree, and the handoff no longer asks anyone to configure Apple.

### How OAuth is mounted, and why it is narrow

better-auth was being used as a library: `auth.api.*` only, with its router unmounted, so there was no callback URL for a provider to return to. Two options were weighed.

Mounting its handler wholesale would have published its entire route surface — `sign-in/email`, `sign-up/email`, `list-sessions`, `update-user`, `change-email`, `delete-user` and more — none of which this product offers, several of which would quietly become a second way to do things the hand-written API deliberately controls.

What is built instead: better-auth's `basePath` is `/v1/auth`, but exactly one of its paths is registered with Fastify, the OAuth callback. The library still owns the OAuth state, the PKCE verifier, the code exchange and the session cookie — nothing cryptographic is hand-rolled. `apps/api/test/oauth.test.ts` asserts that ten of its endpoints answer 404 and that two of ours still answer, so the suite fails if that prefix is ever opened up.

### Account linking

Pinned rather than defaulted, because an email address from a provider is a claim and not proof:

| Setting | Value | Why |
|---|---|---|
| `trustedProviders` | `[]` | No provider bypasses its own `email_verified`. |
| `allowDifferentEmails` | `false` | An identity is never attached to a different address. |
| `requireLocalEmailVerified` | `true` | An unverified local account cannot be taken over by a provider claiming its address. |

### MFA: available, not built, and here is the cost

The installed better-auth (1.7.23) ships a `two-factor` plugin with TOTP, backup codes and the endpoints to enrol, verify, disable and regenerate. It is the right mechanism — standards-based, maintained, no custom cryptography — and it needs no external credentials, so nothing blocks it.

What it does need is a **schema migration**: a `twoFactor` table holding the secret and backup codes, plus a `two_factor_enabled` column on `users`. That is a forward-only hand-written migration against the platform tables that hold every account, and CLAUDE.md requires it to be reviewed rather than written in passing at the end of a long pass. A half-applied MFA migration is worse than no MFA.

So MFA is recorded as **not started**, with the path known:

1. `packages/db/migrations/NNNN_two_factor.sql` — the table, the column, and no RLS, since these are platform-level like `users` and `sessions`.
2. Register the plugin, and expose enrolment, verification and recovery through hand-written `/v1/auth/mfa/*` routes, the same narrow way the OAuth callback is exposed.
3. Reauthentication before enabling, disabling or regenerating codes; backup codes hashed, never stored in the clear.
4. Enrolment, challenge and recovery screens on the shared auth shell, in both languages.
5. Negative tests: a wrong code, a replayed code, a spent backup code, a challenge without a session, and the rate limit the plugin already applies.

This is the one functional gate still open that no external dependency is holding up.
