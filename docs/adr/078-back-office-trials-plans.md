# ADR-078 — The Back Office: platform administration, trials, plans and Google-only onboarding

Status: proposed · Date: 2026-12-10 · Task: 19.x

Depends on ADR-015 (identity), ADR-066 (sign-in and two-factor), ADR-076 (the marketing site). Relates to ADR-077 (Paddle billing), which is **still proposed and not implemented** — see §9. Answers owner decision C9 ("trial or pilot offer") with the 48-hour trial the owner specified on 2026-12-10.

## Context

The owner wants a commercial control plane: a real administrative application, a 48-hour trial, a plan catalogue, and public registration through Google only.

What exists today, verified on `main` at `7bb980ae`:

- `users`, `sessions`, `accounts`, `verifications`, `two_factors` — platform tables, no RLS, better-auth's shape (ADR-015, ADR-066).
- `users.two_factor_enabled` and `/v1/auth/mfa*` — TOTP and backup codes already work.
- `workspaces` (platform) and `memberships` (tenant, RLS) with roles `owner`, `admin`, `builder`, `viewer`. **This is the only authority model in the repository.**
- `workspaces.plan` — a `text` column, default `'free'`. **Nothing reads it to grant or refuse anything.**
- `PLAN_DEFAULTS` in `packages/config/src/limits.ts` — six numbers, identical for every workspace.
- `audit_log` — a tenant table, scoped to a workspace.
- Email verification with a grandfather cut-off, `requireVerifiedEmail` (merged as `e981aaf8`).
- Google OAuth configured and working; GitHub OAuth present in code, with a **credential that was exposed and has never been rotated**.
- No admin, permission, plan, price, subscription, entitlement or trial table. No administrative application.

So: greenfield, with one hard constraint — there is no platform-level authority model to extend, and the tenant one must not be bent into the job.

## Decisions

### 1. Platform administration is a separate authority, not a workspace role

`memberships.role` says what a member may do **inside a workspace they belong to**. A platform admin acts **across** workspaces and belongs to none of them. Adding a `superadmin` value to `memberships.role` would mean administrative power was granted per workspace, inherited by tenant queries, and visible to `withWorkspace` — and a customer who could edit their own membership would become a platform admin. Rejected outright.

Instead, two new **platform** tables (no `workspace_id`, no RLS, like `users`):

```
admin_roles    id (arol_), key (unique), name, description,
               permissions jsonb (array of permission keys),
               is_builtin boolean, created_at, updated_at
platform_admins  id (padm_), user_id (unique, -> users), role_id (-> admin_roles),
                 granted_by (-> users), granted_at, revoked_at, revoked_by,
                 note, created_at, updated_at
```

They carry no `workspace_id` because the subject is a person and the scope is the platform. This is the same deliberate exception `users` and `sessions` already are, and it is narrow: these tables are read only by the admin authorization path, never from a tenant query path, and `app_rw` still has no `BYPASSRLS`.

A revoked grant is kept, not deleted: "who had access in October" is an audit question.

### 2. Permissions are default-deny, and the server decides

A permission key (`users.read`, `trials.extend`, `plans.publish`, …) is granted only by appearing in the admin's role's `permissions` array. The check is:

```
requireAdmin(session, "trials.extend")
```

which throws unless **all** of the following hold: a valid session; the user has a non-revoked `platform_admins` row; `users.two_factor_enabled` is true; and the permission key is in the role. There is no wildcard that means "everything" except the built-in `superadmin` role, and that role is not editable through the API.

Nothing about this is expressible from the browser. There is no admin flag on the session response, no role in a JWT claim, and no client-side route guard that grants anything — the Back Office asks the server what it may show, and every action re-checks. **Visiting `/admin` with no grant returns 403 from the API and an empty shell from the UI.**

### 3. Admin access requires two-factor, always

Any administrative permission check fails with `admin_mfa_required` when `two_factor_enabled` is false. This is not configurable, and it applies to the bootstrap admin too: the first admin must enrol before they can do anything beyond reading their own status. Two-factor already exists (ADR-066 §D), so this is an authorization rule, not new cryptography.

### 4. Bootstrap, without a self-escalation hole

The first admin cannot be created through the API, because creating admins requires `admins.write`, which nobody has yet. It is created by a **migration-time seed from configuration**: `BOOTSTRAP_ADMIN_EMAIL`, read once, which grants `superadmin` to the user with that verified address if one exists, and otherwise records a pending grant that is applied when that address next verifies.

Properties: the value is an environment variable, so it is set by whoever controls deployment; it grants to a **verified** address only; it is idempotent; and it is logged in the admin audit trail as a bootstrap grant. No API route can ever mint the first admin, and no customer action can.

### 5. Trials: 48 hours, server-clocked, one per subject

```
trials  id (trl_), workspace_id (-> workspaces), plan_key,
        status (active|expired|terminated|converted),
        started_at, ends_at, original_ends_at,
        extended_seconds, extension_count,
        terminated_at, terminated_by, terminated_reason,
        created_by, created_at, updated_at
```

A trial belongs to a workspace, so `trials` is a **tenant** table: `workspace_id text not null`, forced RLS, the standard policy, a two-tenant test, all access through `withWorkspace`.

- **Duration** defaults to 48 hours, from a configurable platform setting, not a constant at the call site. `ends_at` is computed **on the server** from `now()` plus the duration. The client never sends a time, and nothing reads a client clock.
- **Eligibility and repeat abuse.** A separate platform ledger `trial_grants (subject_hash, first_granted_at, grant_count)` keyed by a hash of the normalised email **and** by user id records that a subject has had a trial. Deleting the workspace and starting again does not clear it. The ledger stores a hash, not the address.
- **Races.** One active trial per workspace is enforced by a unique partial index (`where status = 'active'`), not by a read-then-write. Activation takes `select ... for update` on the workspace row, so two concurrent activations produce one trial and one `trial_already_active`.
- **Expiry is derived, never a background flag.** A trial is expired when `now() >= ends_at`; the status column is a cache the janitor maintains for reporting. Entitlement never depends on the janitor having run, so a stalled worker cannot extend anyone's access.
- **Extension and termination** are admin actions behind `trials.extend` and `trials.terminate`, each audited with the before and after, and each bounded: an extension has a maximum total and a maximum count, both platform settings, so a mis-click cannot grant a year.
- **After expiry, data is kept.** Expiry removes trial-only *capability*; it deletes nothing and does not touch memberships. A lapsed workspace stays readable to its members, which is also what ADR-077 §7 says about cancellation.

### 6. Plans are a versioned catalogue; entitlement is derived

```
plans         id (pln_), key, version, status (draft|published|retired),
              name, description, capabilities jsonb, limits jsonb,
              is_public boolean, sort_order,
              published_at, published_by, retired_at, retired_by,
              created_by, created_at, updated_at,  unique (key, version)
plan_prices   id (ppr_), plan_id (-> plans), interval (monthly|annual),
              amount_cents integer, currency text, is_contact_sales boolean,
              created_at, updated_at,  unique (plan_id, interval)
```

A published version is **immutable**: editing a published plan creates the next version as a draft. This is what makes "what did this customer buy in January" answerable, and it is why the catalogue is versioned rather than mutable.

Entitlement is a **derived, server-authoritative function**, in `packages/contracts` so the engine and the api agree:

```
entitlement(workspace) = f(active trial, entitlement grants, workspaces.plan)
```

and never an input from the browser. `workspaces.plan` stays as a cache so existing queries keep working, exactly as ADR-077 §5 proposes.

### 7. Non-payment entitlement grants, and the line this ADR will not cross

Administrators need to give a customer a plan without a payment — a pilot, a goodwill extension, an enterprise deal invoiced offline. That is:

```
entitlement_grants  id (egr_), workspace_id, plan_key, plan_version,
                    reason text not null, granted_by, granted_at,
                    expires_at, revoked_at, revoked_by, created_at, updated_at
```

A tenant table with forced RLS. `reason` is `not null` with a length floor: an unexplained grant of paid capability is not acceptable in an audit.

**These grants are explicitly not payments.** They set no transaction, produce no invoice, and are reported as what they are. This ADR creates **no** Paddle customer, subscription, transaction, price id or webhook, and marks nothing as paid. ADR-077 remains the design for real billing; it is proposed, unapproved, blocked on C1, C7(now answered), C8 and C11, and its step 7 is 🔒. Nothing here implements it.

The `Subscriptions` module therefore shows: the derived entitlement, the active trial, and the grant history. It is a **subscription lifecycle inspector**, not a billing system. When ADR-077 is approved, `billing_subscriptions` becomes another input to `entitlement()` and the module gains a tab. Naming it "Subscriptions" while it cannot take money is a real risk of misreading, so the screen says so in its own subtitle.

### 8. Pricing stays one source of truth, without making a prerendered site depend on a database

`apps/marketing` prerenders 88 pages at build time and reads `apps/marketing/src/content/commercial.ts`. The published prices are **$600/month Standard, $6,840/year, Enterprise on a custom quote**, confirmed by the owner on 2026-12-01 and unit-tested in `pricing.test.ts`.

Making the pricing page fetch from Postgres at request time would turn a static marketing page into a database dependency and lose prerendering. Making the database advisory would mean two sources of truth, which is what the owner is asking to end.

Chosen: **the catalogue is the source of truth, and the site is generated from it.** The plan catalogue is seeded with exactly today's published values, so nothing advertised changes. `pnpm plans:snapshot` writes the published, public plans into `commercial.ts`'s typed pricing input, and a test fails the build when the committed snapshot and the catalogue disagree. So a price only changes by publishing a plan version, and the site cannot silently drift from it.

Until a catalogue version is published and reviewed, the site shows the seeded values — which are the current ones. **Pricing CTAs stay on `/contact`**, because that depends on C1 and ADR-077, neither of which this ADR resolves.

### 9. Public registration is Google only; GitHub goes

- **"Take a Demo" replaces "Create account"** as the public call to action, and the journey states the 48-hour free trial plainly before asking for anything.
- **Registration is open to Google and to an email and password.** *(Revised 2026-12-11. This section first said Google only; the owner reversed it on the ground that requiring a Google account turns away everyone who has not got one, which is a real share of the market this product sells into.)*

  Google is offered first, because it is one press and the address arrives already confirmed. The form is there for everybody else.

  What makes opening it safe is not the door being narrow — it is what stands behind it, all of which already existed: the address must be confirmed before the account can own a workspace or hold a trial, the link is single use, resends are capped at three an hour, and the trial ledger is keyed on a hash of the address **and** on the user id, so a second workspace does not buy a second trial.

  `PUBLIC_REGISTRATION` still exists and still closes the password path with `registration_closed`, refused before anything is validated or written so the caller cannot learn whether an address is taken. Its default is now `open`. The route was never deleted, which is why reversing this was a configuration change rather than a rewrite.
- **Existing accounts keep working.** Password sign-in, sessions, and the email-verification gate with its 1 December cut-off are untouched. This is the security work merged as `e981aaf8` and nothing here weakens it.
- **GitHub OAuth is removed** from the configured providers, so `/v1/auth/providers` stops offering it and the button disappears. Accounts already linked through GitHub are **not deleted**: the `accounts` row stays, the user keeps their workspaces, and they sign in by email or by linking Google to the same verified address. A migration reports how many such accounts exist so the decision is made on a number, not a guess.
- **The exposed GitHub client secret must be revoked in GitHub by the owner.** Removing the provider from configuration stops Wakeelk using it; it does not invalidate the credential. That is an owner action in the GitHub console and is a **blocker tracked outside this ADR**, not something code can do.
- OAuth state, PKCE, the CSRF token and session handling are untouched. better-auth owns them (ADR-066) and this ADR adds nothing to that path.

### 10. Where the Back Office lives

A new Vite application, `apps/back-office`, served **on the Studio's origin under `/admin`** by the existing Caddy config.

Same origin is the security-relevant part: the better-auth session cookie is already first-party to that origin, so `requireStudioOrigin` and the existing CSRF token keep working unchanged and no new cross-origin surface is created. A separate subdomain would need a cookie widened to `.wakeelk.org`, which would hand every subdomain the session — a worse trade than any bundle-separation gain.

It is a **separate bundle**, so administrative screens are not shipped to customers. That is defence in depth: authority is decided on the server, and the bundle boundary only reduces what an attacker can read about the admin surface.

API routes live under `/v1/admin/*` and every one of them calls `requireAdmin` with a specific permission. There is no route that reads the admin's role and branches in the client.

The application uses `packages/ui` — the same tokens, the same motion table, the same components — so work is reusable with the Studio. **It does not start the Studio redesign** (ADR-079/080, unmerged).

### 11. Rate limiting and audit

- Admin mutations go through the existing `createActionLimiter` (added with the verification work) keyed on the admin's user id, so a compromised admin session cannot enumerate or mass-mutate at speed.
- A new platform table `admin_audit_log (id (aal_), actor_user_id, permission, action, target_type, target_id, workspace_id nullable, before jsonb, after jsonb, request_id, ip_hash, created_at)` records **every** administrative mutation. It is platform-scoped because an admin action often has no workspace, and it is append-only: no API route updates or deletes a row.
- The existing per-workspace `audit_log` is unchanged; it answers a different question for a different reader.
- Audit entries carry no secrets, no tokens and no password material, and store an IP **hash** rather than an address.

## Consequences

**Good.** Platform authority is separate from tenant authority, so neither can corrupt the other and a customer cannot escalate by editing anything they own. Entitlement is derived and server-side, so a client cannot assert a plan. The trial is server-clocked with a ledger, so repeat abuse and clock games do not work. Pricing has one source and a build that fails on drift. Nothing claims a payment that did not happen.

**Costs.** Four new platform tables without RLS, which this repository is otherwise strict about; each is justified above and each needs review on that basis. The versioned-immutable catalogue is more machinery than a mutable table and is the right call only because plan history has to be answerable. "Subscriptions" names a module that cannot yet take money. The marketing snapshot is a generated file in version control, which someone will eventually hand-edit; the test is what stops that.

**What this does not do.** No payment, invoice, proration, dunning or Paddle integration of any kind. No seat billing, no usage-based billing, no multi-currency. No workspace or account deletion path (none exists — see `docs/marketing/data-deletion-audit.md`). No change to `memberships.role`. No Studio redesign. It does not resolve C1 (what Standard includes) or C3 (limits), so the Back Office can configure capabilities and limits while the **published** promises stay as they are.

**Blocked on.** The owner revoking the exposed GitHub OAuth credential; C8's missing legal name, which still keeps the policy pages `noindex`; and C1 before any pricing CTA leaves `/contact`.
