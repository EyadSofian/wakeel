# ADR-085 — Plans, quotas, agencies and the white-label client portal

Status: accepted (Eyad, 2026-12-11: "finish all the phases and merge") · Date: 2026-12-11 · Depends on ADR-078 (Back Office, plan catalogue, trials, entitlement), ADR-077 (payments, still proposed), ADR-051 (usage measurements), ADR-015 (identity)

The owner asked (2026-12-11) for a complete commercial architecture: three subscription plans (Starter $200, Business $400, Agency $600 a month), feature entitlements, resource quotas, an agency layer with client workspaces, a white-label client portal, custom domains, usage monitoring, client service billing kept apart from Wakeelk billing, and Back Office control. His brief asks for a gap analysis before any implementation. This ADR is that analysis and the design that follows from it. It changes the tenant and authorization model, so it ends at review.

## 1. Gap analysis (main at `228e049e`)

| Area | State | What exists |
|---|---|---|
| Plan catalogue, versioned | **Partial** | `plans` and `plan_prices` (migration 0025, ADR-078 §6): key, version, draft, published or retired, `capabilities` and `limits` as JSON. The Back Office UI and routes are in #221 (open). 0025 is not yet applied in production. No Starter, Business or Agency rows; `limits` has no schema. |
| Entitlement | **Partial** | `entitlement(workspace) = f(trial, grants, workspaces.plan)` in `packages/contracts/src/entitlement.ts`, derived server-side, tested. Workspace-scoped only; nothing knows about an agency. |
| Trials and grants | **Implemented** (schema, repo) | `trials`, `trial_grants`, `entitlement_grants` with forced RLS, a server clock and a ledger (0025, `repos/trials.ts`). |
| Subscriptions, payments, add-ons | **Missing** | ADR-077 (Paddle) is proposed and not implemented. There is no `subscriptions` table and no checkout; the site says checkout is not active. |
| Usage metering | **Partial** | `usage_events` with `mode` live, emulator or eval, idempotent by `sourceKey`, plus a daily rollup (ADR-051). There is no *turn* kind: `conversation` counts conversations, not accepted user messages. Storage and run-concurrency usage are not aggregated per period. |
| Quota enforcement | **Missing** | `PLAN_DEFAULTS` are six fixed numbers. Nothing reads `plans.limits`. The `hard-caps` claim is `planned`. No reservation, no check before creating agents, workspaces, members, uploads or runs. |
| Workspaces and roles | **Implemented** | `workspaces` (platform), `memberships` (tenant, RLS) with owner, admin, builder and viewer roles. A person can belong to many workspaces. This is the only tenant authority model. |
| Platform administration | **Partial** | `admin_roles`, `platform_admins`, `admin_audit_log` and MFA-gated `requireAdmin` (0025; UI in #221). |
| Agency organisations | **Missing** | No agency, agency member, client or allocation concept. An "agency" today is a person who is a member of several workspaces. |
| White-label branding and client portal | **Missing** | One brand, one origin (wakeelk.org with Caddy routing, ADR-076). |
| Custom domains | **Missing** | No domain records, no verification, no on-demand TLS. |
| Client service billing | **Missing** | No service plans, invoices or payment records. |
| Agent templates and duplication | **Missing** | AgentSpec (ADR-079) is one JSON document, a good basis for templates. |
| Audit | **Implemented** | Tenant `audit_log` and platform `admin_audit_log`. |

## 2. Decisions

### 2.1 Plans: reuse the catalogue, give `limits` a schema

Seed `starter`, `business` and `agency` v1 in `plans` and `plan_prices` with the owner's values. Add `PlanLimits` and `PlanCapabilities` zod schemas in `packages/contracts` and parse them on read and write:

```
PlanLimits = { agents | null, workspaces, members, turnsPerMonth, storageBytes,
               clientWorkspaces?, membersPerClientWorkspace?, customDomains?, concurrentRuns? }
```

`null` agents means no cap on how many may be created. It never means unlimited usage: turns, storage and concurrency always have a number. The marketing site's plan file (#228, `content/plans.ts`) becomes the generated snapshot ADR-078 §6 already describes, so a price changes only by publishing a version. Published versions stay immutable, so an existing customer keeps the version they bought.

### 2.2 Subscriptions and add-ons, payment provider unchanged

```
subscriptions        id, owner_kind (workspace|agency), owner_id, plan_key, plan_version,
                     interval, status (trial|active|past_due|grace|suspended|cancelled|expired),
                     current_period_start, current_period_end, grace_ends_at, provider, provider_ref
subscription_addons  id, subscription_id, kind (client_workspace|turns_1000|storage_10gb|custom_domain),
                     quantity, approved_by, approved_at, period_start, period_end
```

Entitlement becomes `f(subscription, trial, grants, workspaces.plan)`, with the same derive-never-assert rule. A subscription changes only through verified provider webhooks or an audited admin action. Add-ons exist only with an approval record (`approved_by`): **no usage ever creates a charge by itself**. Payment collection stays behind ADR-077; until the owner decides it, subscriptions are created by admins (grant-like), which is honest about what can be sold.

### 2.3 Quotas: one module, atomic reservations

`packages/quota` (pure, with ports) decides; the API and worker call it before:

- creating agents, workspaces, client workspaces, members and invitations
- uploading files and indexing knowledge
- starting a live turn

Counters:

```
usage_counters  scope_kind (workspace|agency), scope_id, period (YYYY-MM or 'current'), kind, used, limit
```

A reservation is one conditional statement, `update … set used = used + $n where used + $n <= limit returning used`, so two concurrent requests cannot both pass the last unit. A failed reservation is `quota_exceeded`, with a code, title and fix, and it shows in the trace.

**AI turn** = one accepted inbound user message processed by a live conversation, keyed by `turn_id`. Retries, duplicate deliveries and the several model calls inside one turn count once. Emulator and eval traffic never count (CLAUDE.md §9). Failed turns count only once the model was called; that rule is documented on the pricing FAQ. A new `turn` usage kind records it; tokens stay metered separately for cost reporting.

At a limit: refuse the new resource-consuming action with an explanation and the approved way to add capacity. Never delete data, never pause existing published agents mid-conversation, never charge.

### 2.4 Agencies: an organisation above workspaces, with no new path around RLS

```
agencies            id (agy_), name, owner_user_id, status, created_at      — platform table
agency_members      id, agency_id, user_id, role (owner|admin|developer|billing|support)  — platform
agency_workspaces   agency_id, workspace_id UNIQUE, client_name, status (active|suspended)  — platform
agency_member_access agency_member_id, workspace_id                         — which clients a member may open
resource_allocations agency_id, workspace_id, limits jsonb                  — the agency's split of its pool
```

`workspace_id UNIQUE` means a client workspace belongs to at most one agency.

**Agency staff reach client data only as members of that workspace.** Granting an agency developer access to client A *provisions a real `memberships` row* in A (role builder or admin), and revoking it deletes that row. Tenant queries keep going through `withWorkspace`; RLS is not disabled, widened or bypassed, and `app_rw` gets no new rights. The agency tables only decide *who may be provisioned*, through `requireAgency(session, agencyId, permission)` (default-deny, server-side, like `requireAdmin`).

The agency dashboard's totals come from a worker rollup (`agency_usage_rollups`) written per workspace inside `withWorkspace`, then summed; it never reads tenant rows across workspaces in one query. Client users are ordinary members of their own workspace and can never see another client or the agency's subscription and costs, because none of that is in their tenant.

Effective entitlement for a client workspace is `min(agency plan, agency subscription status, resource allocation, client service status)`. A suspended agency subscription restricts its client workspaces according to the grace policy (§2.7). It never deletes them.

### 2.5 White-label portal and custom domains

```
agency_branding  agency_id, display_name, logo_file_id, favicon_file_id, primary_color, secondary_color,
                 support_email, support_url
agency_domains   id, agency_id, hostname UNIQUE, verification_token, verified_at, tls_status, removed_at
```

- The client portal is the same Studio with a reduced navigation chosen per client: analytics only, client management, or agent builder access.
- Branding is resolved **server-side from the request's verified hostname**, never from a query string or the browser.
- A domain is verified by a DNS TXT record (`_wakeelk.<host>`). TLS is issued on demand by Caddy, whose `ask` endpoint answers yes only for verified, non-removed hostnames.
- A hostname is unique across all agencies.
- The "Operated on Wakeelk" legal and infrastructure disclosure stays on every branded page.
- Branding colours are validated for contrast before they are saved.

### 2.6 Client service billing, records only

`agency_service_plans`, `agency_client_subscriptions`, `agency_client_invoices` and `agency_client_payments`: the agency's own prices, invoices it issues, and payments it records. These are agency platform tables, never mixed with Wakeelk's `subscriptions`. Wakeelk never holds client money, splits payments or charges commission. Invoices name the agency as the seller. No card data is stored anywhere.

### 2.7 Lifecycle and grace

| Status | Effect |
|---|---|
| `past_due` | Everything works, plus a banner. |
| `grace` | Proposed 14 days. Live agents keep answering; creating and publishing stop. |
| `suspended` | Live agents stop answering, with a clear message to the end user. The Studio becomes read-only and export stays available. |
| `cancelled` / `expired` | Data kept. Deletion only on written request (the existing data-deletion promise). |

Nothing is deleted automatically.

### 2.8 Templates

An `agent_templates` row stores an AgentSpec with secrets, knowledge-base contents and conversation data stripped. Knowledge references become empty placeholders to fill per client, and secret references stay names, never values. Duplicating an agent into another workspace of the same agency reuses the same path.

## 3. Phases (one task, one PR each; 🔒 marks human review)

| Phase | What | Review |
|---|---|---|
| 1 | This ADR and the gap analysis | 🔒 |
| 2 | `PlanLimits` and `PlanCapabilities` schemas, seed the three plans, `turn` usage kind, `packages/quota` with reservations, enforcement at the creation points and live turns | 🔒 |
| 3 | Agencies, agency members, client workspaces, access provisioning through memberships, `requireAgency`, two-tenant and cross-client tests | 🔒 |
| 4 | Agency dashboard and centralised agent management; templates and duplication | |
| 5 | Branding and the client portal's reduced navigation | |
| 6 | Verified custom domains and Caddy on-demand TLS | 🔒 |
| 7 | Client service plans, invoices and payment records | |
| 8 | Wakeelk subscriptions and add-ons, through ADR-077's provider once decided | 🔒 |
| 9 | Pricing page from the catalogue snapshot; commercial documentation | |
| 10 | Security, performance and browser suites across the above | |

Phase 2 can start as soon as ADR-078 (#221) is merged and 0025 is applied in production.

## 4. Owner decisions (defaults taken)

Eyad approved the whole plan on 2026-12-11 without answering the six questions one by one, so the recommended answers below are the ones implemented. Each is a configuration value or a single code path, so changing one later is a small change.

1. **Grace policy**: 14 days of grace, then read-only plus export. *Taken.*
2. **Failed turns**: a live turn counts once it starts processing an accepted message; retries and duplicates never count twice. *Taken (simplified: counted at turn start, keyed by the inbound event).*
3. **Concurrency cap**: `concurrentRuns` is a configurable limit in the plan; enforcement follows the turn limit. *Taken.*
4. **Add-on prices**: $30, $10, $20 and $15 as proposed; shown, and granted only by an approved admin action until payments exist. *Taken.*
5. **Payment provider**: ADR-077 stays proposed; subscriptions are granted by admins until it is decided. *Taken.*
6. **Client sign-in**: both on the agency's verified domain and on wakeelk.org; branding only on the verified domain. *Taken.*

## 5. Consequences

The agency layer adds platform tables (no RLS, like `workspaces` and `admin_roles`). Each is read only by the agency authorization path and the worker rollup, and tenant data stays behind `withWorkspace` with RLS unchanged. Access through provisioned memberships means one more place to keep in sync, which the tests must cover: revoking an agency member removes every provisioned membership. Quotas add a counter write on every live turn, a single conditional `UPDATE` on a hot row; it may need per-period sharding at high volume, which phase 10's load test will show.
