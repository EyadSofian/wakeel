# ADR-098: Plans, subscriptions and users in the Back Office, and one price list

**Status:** accepted (2026-12-13). Eyad wrote "Approve, merge them", approving the five recommended answers below.
**Owner input:** Eyad, 2026-12-13: make the Back Office fully featured for plans, pricing, subscriptions and users, and make the landing page read its prices from it.
**Builds on:** ADR-078 (Back Office, versioned catalogue, grants), ADR-085 (plans, quotas, lifecycle), ADR-088 (platform-managed keys and model tiers), ADR-092 (one dashboard system).
**Changes:** ADR-078 §8 (pricing from a build-time snapshot) is replaced by §3 below. ADR-085 §2.2 (`subscriptions`) is narrowed to what can be honest without a payment provider (§4).

## Context

What is on `main` at `308d745b`:

- `plans` and `plan_prices` exist (0025), seeded with Starter, Business and Agency v1 (0027) and model tiers (0033). Admin permissions `plans.read`, `plans.write` and `plans.publish` exist, but **no endpoint reads or writes the catalogue**. The Back Office's Plans, Subscriptions, Integrations and Settings screens are placeholders.
- Prices are typed by hand in three places: the 0027 seed, `PLAN_CATALOG_V1` in `packages/contracts/src/plan-limits.ts` (the Studio home plan card and the Back Office read it), and `apps/marketing/src/content/plans.ts` (`usd(200)`, `usd(400)`, `usd(600)`). A price change today is three edits and a deploy, and nothing stops them disagreeing.
- Entitlement resolves limits from **whatever version of the plan key is published now** (`packages/db/src/repos/quota.ts`). So publishing a new version changes every existing customer at once, and retiring a key leaves its customers with **no limits at all** (`limits: null` is "not enforced").
- `entitlement_grants.plan_version` is stored and ignored.
- The workspace screen's grant form defaults `planKey` to `"standard"`, which is not a plan, in a free-text field.
- There is no subscription record, no suspension, and no way to suspend a user or end their sessions.
- `listPlatformUsers` and `listPlatformWorkspaces` count `memberships` and join `trials` on the platform connection, where forced RLS returns no rows: member counts read 0 and trial columns read null in production. The tests pass because they insert as the migrator.

No payment provider is integrated, and this ADR integrates none. ADR-077 remains the design for taking money.

## Decisions

### 1. Plan and price lifecycle

```
draft ──publish──▶ published ──(next version published)──▶ retired
                       └────────────retire────────────────▶ retired
```

- **Draft.** The only editable state. Name, Arabic name, description, Arabic description, limits, capabilities (including `modelTier`), monthly and annual prices, contact-sales, public flag and sort order. At most one draft per key (a partial unique index). Edits use `ETag` / `If-Match`, so two administrators cannot overwrite each other. A draft can be deleted; nothing else can.
- **New key.** `POST /v1/admin/plans` creates version 1 as a draft.
- **Changing a published plan.** `POST /v1/admin/plans/{key}/draft` copies the newest version, prices included, into version *n + 1* as a draft. Published rows are never updated; the repository refuses it and a test covers that (ADR-078 §6).
- **Publish.** `POST /v1/admin/plans/{id}/publish` with `If-Match` and the confirmation the Back Office asks for. It validates the whole plan with the same zod schemas used on read (`PlanLimits`, `PlanCapabilities`, a monthly price or contact-sales). In one transaction, the previous published version of the key becomes `retired` and the draft becomes `published`; the existing `plans_published_key_idx` guarantees one published version per key.
- **Retire.** `POST /v1/admin/plans/{id}/retire` with a reason takes a key off sale: it leaves the pricing page, and new subscriptions cannot pick it.
- **Prices belong to a version.** A published price is as immutable as its plan. Changing a price is a new version.
- **Permissions:** `plans.read` reads, `plans.write` creates and edits drafts, `plans.publish` publishes and retires. Each mutation writes an admin audit entry with `before` and `after`.

**Workspaces on an old version keep it.** Entitlement resolves `(key, version)`, not "the key's published row":

| Source | Version used |
|---|---|
| Subscription | its stored `plan_version` |
| Grant | its stored `plan_version` (stored today, honoured from now on) |
| Trial | the published version when the trial was started, stored on the trial row |
| `workspaces.plan` only | the published version, else the newest version of that key |

A retired version still has limits, so retiring never unenforces anyone. Moving a customer to the new version is an explicit, audited **change plan** (§4). A bulk "move everyone on v1 to v2" action is left for later; it is a loop over the same action.

Two new nullable columns, `plans.name_ar` and `plans.description_ar`, let a plan created in the Back Office show on the Arabic site without a code change.

### 2. The public plans endpoint

`GET /v1/plans`: no authentication, no cookie needed, no CSRF (it changes nothing).

- Returns the published, `is_public` plans in `sort_order`: key, version, names and descriptions in both languages, limits, the public capability flags and model tier, and monthly and annual prices (cents, currency, contact-sales). It returns no ids of users, no draft or retired plan, and nothing an administrator typed in a reason.
- `Cache-Control: public, max-age=60, stale-while-revalidate=600`, a strong `ETag` over the body, and `304` on `If-None-Match`.
- The API keeps the response in memory for 30 seconds and drops it when this process publishes or retires a plan. With several API instances, a price change is visible everywhere within 30 seconds plus the browser's 60.
- Response and query are zod schemas in `packages/contracts/src/plans.ts`, and the route is in the OpenAPI file.

### 3. How the public site gets its prices: runtime fetch over a bundled fallback

Options:

| | Build-time snapshot (ADR-078 §8) | Runtime fetch with a bundled fallback |
|---|---|---|
| A price change reaches the site | at the next deploy | within about a minute |
| Pre-rendered HTML and SEO | current at build | the build's prices; corrected on load |
| Works when the API is down | yes | yes, shows the bundled prices |
| Moving parts | a snapshot command and a drift test | one fetch, one fallback |

**Chosen: runtime fetch with a bundled fallback.** The owner asked for the Back Office to drive the price; a deploy in between is the duplicate step we are removing.

- The site and the Studio share `wakeelk.org`, and the Studio's Caddy already forwards `/v1/*` to the API, so the site fetches `/v1/plans` from its own origin. **No CORS change.** `vite dev` proxies `/v1` to the local API.
- The pre-render uses the bundled fallback: `PLAN_CATALOG_V1`, mapped to the public shape. If `WAKEELK_PLANS_URL` is set at build time and answers, the build bakes those plans in instead, so a fresh deploy already shows current prices.
- On load, the pricing sheet fetches `/v1/plans` (a 4-second timeout, no retry loop). If the answer parses and differs, the numbers update in place. Any failure leaves the bundled prices, which are real published prices, and logs nothing to the visitor.
- **No layout shift.** Price figures use tabular numerals in a box with a reserved width, so a changed amount does not move anything. Only a change in the number of public plans can reflow the sheet, and that happens once, at load, after a publish.
- **Words stay with the site, numbers come from the catalogue.** Marketing copy (audience, features, support, calls to action, Arabic wording) stays in `content/plans.ts`, keyed by plan key, because it is marketing copy with honesty tests. Name, price, allowances and order come from the catalogue. A public key the site has no copy for shows its catalogue name, description and allowances with no feature list. A key the site has copy for but the catalogue does not publish is not shown.
- The Studio's home plan card reads the same endpoint (through the Studio's query cache) instead of `PLAN_CATALOG_V1`.

**What happens to the duplicates.** `PLAN_CATALOG_V1` stays as the seed's reference and the site's fallback, and nothing else reads it. The prices in `content/plans.ts` go. The 0027-equals-catalogue test stays.

### 4. Subscriptions without a payment provider

A subscription is **which plan a workspace is on, for which period, and whether it is running**, set by an administrator. It records no payment.

```
subscriptions  id (sub_), owner_kind ('workspace'), owner_id, plan_key, plan_version,
               interval (monthly|annual), status (active|suspended|cancelled),
               current_period_start, current_period_end,
               suspended_at, suspended_by, suspended_reason,
               cancelled_at, cancelled_by, cancelled_reason,
               created_by, created_at, updated_at
```

- **A platform table, like `workspaces` and `plans`.** Tenants never write it, administrators act across workspaces, and the subscription list filters across all of them. The owner is `owner_kind` + `owner_id`, ADR-085's shape, so an agency subscription later is a new `owner_kind`, not a new table. It is read only by the admin path, by the Studio's subscription endpoint after `requireMember`, and by the worker for the turn's own workspace. A test shows a member of workspace B cannot read A's subscription through the Studio endpoint.
- **One live subscription per workspace** (unique partial index on `owner_id` where `status <> 'cancelled'`).
- **Trialing is not stored twice.** Trials stay in `trials`. The list shows "Trialing" for a workspace whose trial is live and which has no active subscription.
- **Derived states.** "Expiring soon" is an active subscription whose period ends within 14 days. After `current_period_end`, ADR-085's taken decision applies: 14 days of grace in which everything works and the Studio shows a banner, then the subscription is **lapsed** and live traffic is refused exactly as for a suspension, with its own code. Nothing is deleted.
- **Entitlement:** `grant > active subscription (within period + grace) > live trial > workspaces.plan`. `workspaces.plan` keeps being updated as the cache, so existing queries keep working.
- **Actions** (each needs a reason of at least 8 characters, a confirmation in the Back Office, and writes an admin audit entry with `before` and `after`):
  - create: plan (a published plan), interval, period end;
  - change plan: to a published plan's current version, period unchanged;
  - extend period: by whole days (1 to 366);
  - extend trial: the existing trial endpoint;
  - suspend and resume;
  - cancel: immediate. There is no "at period end" without payments.
- **History** is the admin audit log filtered to the workspace. There is no second event table.
- **Permissions:** `subscriptions.read` reads; a new `subscriptions.write` covers create, change, extend, suspend, resume and cancel. The built-in Billing role gains it.

**Suspension is enforced on the server.** A suspended or lapsed workspace runs **no turns**: Bridge message admission answers a problem document with `workspace_suspended` or `subscription_lapsed` from `errors.ts`, and the worker refuses a turn that was already queued with the same code in the trace. Emulator turns are refused too, because the platform pays for every model call (ADR-088). The Studio shows the code's title and fix. Reading, editing and exporting keep working; a fully read-only Studio is a later step.

### 5. Suspending a user

```
users  + suspended_at, suspended_by, suspended_reason, last_sign_in_at
```

- **Suspend** (`users.write`, reason required, confirmation): in one transaction it sets `suspended_at` and deletes every session of the user. better-auth's `databaseHooks.session.create.before` refuses a new session for a suspended user, which covers every sign-in path (password, Google, the two-factor step) in one place, answering `account_suspended`. `requireSession` also checks it, so a session that survives anywhere is refused.
- **Unsuspend** clears the columns and creates nothing: the person signs in again.
- **Force sign-out** deletes every session without suspending.
- **Guards:** an administrator cannot suspend or sign out themselves, and cannot suspend a user who holds a live admin grant (revoke the grant first), so the platform cannot lose its last superadmin by accident.
- API keys belong to workspaces, not people, and are not touched. Their workspace's owners manage them.
- **User detail** shows workspaces and role in each (through `lookup.user_workspace_ids` and a scoped read per workspace), sign-in methods (`accounts.provider_id`, never tokens), two-factor status, last sign-in (`last_sign_in_at`, set by the session create hook), live session count and suspension. Nothing secret is selected.

### 6. The cross-tenant counts

The member count, the workspace count and the trial columns in the Back Office lists move to `lookup` functions owned by `app_lookup` (ADR-015), returning ids, counts, a plan key and dates only. The application role keeps no `BYPASSRLS`.

## Consequences

- One price list: the catalogue. A price changes by publishing a version, and the site follows within about a minute.
- Old versions keep their customers, so a published price is a promise kept. The cost is that "what is customer X on" can differ from the pricing page, which the subscription screen shows.
- Subscriptions are a platform table. This is the same call as `workspaces` and `plans`, and it is reviewed on that basis.
- Suspension stops turns, which is the expensive part. A fully read-only Studio for suspended workspaces is not in this ADR.
- New error codes: `workspace_suspended`, `subscription_lapsed`, `account_suspended`, `plan_not_published`, `plan_draft_exists`.
- Migrations: `0034_plans_subscriptions_users.sql`, additive only.
- New permission: `subscriptions.write`.

## Plan (stacked PRs)

| PR | Scope |
|---|---|
| ADR | this document |
| 1 | Admin plans and prices API, publish and retire, `GET /v1/plans`, version-pinned entitlement, contracts and OpenAPI |
| 2 | Back Office Plans: list, editor, preview, publish with confirmation, retire, version history |
| 3 | Subscriptions: table, endpoints, enforcement, Back Office list and detail; real plan picker in place of `"standard"`; the lookups in §6 |
| 4 | Users: detail, suspend and unsuspend, force sign-out |
| 5 | Public site pricing and the Studio plan card read `/v1/plans` |

## Decided by Eyad (2026-12-13): the recommended answer to each

1. **Old versions keep their customers** (recommended), or every customer follows the newest published version.
2. **Runtime fetch with a fallback** (recommended), or keep the build-time snapshot of ADR-078 §8.
3. **Grace after the period ends:** 14 days then lapsed (ADR-085's taken default, recommended), or lapse at period end.
4. **Suspension stops emulator turns too** (recommended, because the platform pays for the model), or only live traffic.
5. **Billing role gets `subscriptions.write`** (recommended), or only superadmins manage subscriptions.
