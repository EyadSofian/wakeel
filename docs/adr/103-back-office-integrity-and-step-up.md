# ADR-103: Back Office integrity: atomic audit, keyed address hashes, a role ceiling and step-up

**Status:** accepted (2026-12-13). Eyad wrote "Approve both".
**Owner input needed:** Eyad. Decisions 2 (key fallback) and 5 (step-up window and what counts as proof) are policy.
**Builds on:** ADR-078 (Back Office, `admin_audit_log`, admin MFA), ADR-098 (plans, subscriptions, users), ADR-066 §D (two-factor).

## Context

An audit of the Back Office on `main` at `457f8860` scored it 6.7/10. The findings this ADR answers:

1. **The audit entry is not part of the change.** Every admin route made its change, committed it, then wrote the audit entry with a separate statement on the pool (`auditAdmin` → `deps.db.platform`). If that write failed (a lost connection, a full disk, a check constraint), the change stood and nothing recorded who made it. ADR-078 §11 says the trail records **every** administrative mutation; the code could not guarantee it. The Studio's own `audit_log` already writes in the change's transaction (`config-vars.ts`).
2. **The address hash is unkeyed.** `ip_hash` was `sha256(ip)`. There are about 4.3 billion IPv4 addresses, and a GPU reverses all of them in seconds, so a leaked audit table gave the addresses back. ADR-078 §11's intent ("a hash, not an address") was not met.
3. **`admins.write` has no ceiling.** Any role holding it could grant any role, including `superadmin`, and could revoke or downgrade an administrator who held more than it did. Today only `superadmin` holds `admins.write`, so this was latent, but a custom role is one row away.
4. **No fresh proof before destructive actions.** A signed-in administrator's session (up to 7 days, and possibly left open on a shared machine) could suspend users, cancel subscriptions and grant administrator access with no further check.
5. **Path parameters were cast, not parsed**, and **responses were never parsed**, so a repository that started returning a column it should not have would ship it.

## Decisions

### 1. A change and its audit entry commit together

Every administrative mutation runs through one of two helpers in `apps/api/src/admin.ts`:

- `adminChange(caller, change, entry)`: a platform transaction. `change(tx)` runs, then the entry is appended **in the same transaction**.
- `adminWorkspaceChange(caller, workspaceId, change, entry)`: the same inside `withWorkspace`, so RLS still scopes the change. `admin_audit_log` is a platform table without RLS (ADR-078 §11), so the tenant transaction may write it.

Repositories that change platform rows take `PlatformDb = NodePgDatabase | Tx`. Their own `transaction()` becomes a savepoint inside the caller's, so their internal atomicity is unchanged and nothing commits until the caller's transaction does. The entry is built from the change's result, so it records what happened, not what was asked.

The bootstrap grant (ADR-078 §4) writes its grant and its entry in one transaction too.

**A change that cannot be recorded is not made.** The api answers `internal_error`, and a test makes the audit insert fail (a trigger, installed as superuser) and checks the suspension, the workspace grant and the administrator grant were all rolled back.

### 2. The address hash is HMAC-SHA256 under a deployment secret

`ip_hash = HMAC-SHA256(key, ip)`, hex. The column's check (`^[0-9a-f]{64}$`) is unchanged.

The key comes from a new optional secret, **`ADMIN_AUDIT_IP_KEY`** (at least 32 characters; `openssl rand -base64 32`), so it can be rotated on its own.

**Fallback when it is unset:** a 32-byte key derived from `AUTH_SECRET` with HKDF-SHA256 and the label `wakeel/admin-audit-ip-hash/v1`. The derived key is not the auth secret and cannot be turned back into it, and no deployment has to change anything to get keyed hashes. The api logs which source it used at boot ("ADMIN_AUDIT_IP_KEY" or "derived from AUTH_SECRET"), never the key.

Consequences:
- Rows written before this change keep their unkeyed hashes. They cannot be re-keyed, because the addresses were never stored. Two entries hash the same only if they used the same key.
- Rotating the key (or `AUTH_SECRET`, under the fallback) means old and new entries no longer correlate. That is the price of a key that can be rotated, and it is acceptable for a value that exists only to say "these two actions came from the same address".

**Recommendation for production:** set `ADMIN_AUDIT_IP_KEY` explicitly, so rotating `AUTH_SECRET` (which signs every session) does not also break audit correlation.

### 3. The granter's role is the ceiling

`roleWithin(actor, target)` in `@wakeel/contracts`:
- the built-in `superadmin` may grant, change and revoke every role, including `superadmin`;
- `superadmin` itself can be granted or revoked only by a `superadmin`, whatever permissions another role lists, because its authority includes permissions added to the catalogue later;
- any other role may reach a role only when every permission of that role is one it holds.

`grantAdmin` checks the role being granted **and** the role the person holds now. `revokeAdmin` checks the role being withdrawn. Both run inside the transaction, with the live grant row locked, so a concurrent change cannot slip between the check and the write. A refusal is the new code `admin_role_ceiling` (403): "This role is above your own. Ask a super administrator to grant, change or revoke it."

### 4. Parse what comes in and what goes out

- Path parameters are parsed with zod by `pathParams(schema, request)`. A value that does not parse cannot name anything that exists, so the answer is `not_found` (or the resource's own, such as `plan_not_found`), the same answer a well-formed id that does not exist gets. Every `/v1/admin/*` route and every Studio route that passed a raw string into a query now does this. The Bridge and emulator routes that already parsed right after the cast keep their current `validation_failed` answer: changing it would change the public Bridge contract. They read a parameter with `bridgePathParam`, which keeps that answer. The router accepts a path segment of up to 256 characters (the Bridge publishes 255-character caller ids), and its own refusals are problem documents: a longer segment is `not_found`, broken percent-encoding is `validation_failed` (clarified in p34-1).
- Every `/v1/admin/*` response is parsed with its contract schema (`packages/contracts/src/admin-api.ts`) before it is sent. A field the schema does not name is dropped. The Back Office infers its types from the same schemas.

### 5. Step-up: a fresh two-step code before destructive actions

These actions need a **two-step code entered in the last 5 minutes in this session**:

| Action | Route |
|---|---|
| Suspend or restore a person | `POST /v1/admin/users/:id/suspend`, `/unsuspend` |
| Suspend or cancel a subscription | `POST /v1/admin/subscriptions/:id/suspend`, `/cancel` |
| Revoke an entitlement grant | `DELETE /v1/admin/workspaces/:id/grants/:grantId` |
| Grant, change or revoke administrator access | `POST /v1/admin/admins`, `DELETE /v1/admin/admins/:userId` |
| Retire a plan | `POST /v1/admin/plans/versions/:id/retire` |

Reads and reversible, low-impact actions (extend a trial, extend a subscription, sign a person out, edit a draft) do not need it: asking for a code on every click teaches people to type it without reading.

- **Proof is a TOTP code only.** Not a recent sign-in: a Google sign-in is not challenged for a second factor by better-auth (its two-factor hook covers `/sign-in/email`, `/sign-in/username` and `/sign-in/phone-number` only, checked in 1.7.23), so a fresh session proves nothing about the authenticator. Not a recovery code: those are the last-resort way back into an account, and spending one to confirm a click would leave fewer for when they are needed.
- **`POST /v1/admin/step-up { code }`** verifies the code with better-auth's `verifyTOTP` for the signed-in session (which, for a session that already exists, checks the code without rotating the session) and records the time against **this session's id** in Redis, expiring after 5 minutes. A new session, a sign-out or a different device starts with no step-up.
- **Attempts are limited**: better-auth does not count wrong codes from an existing session, so the api allows 5 wrong codes per administrator per 15 minutes (`createActionLimiter`), then answers `rate_limited` with the wait.
- **Refusal:** `admin_step_up_required` (403): "Confirm it is you. Enter the code from your authenticator app, then try again." The Back Office catches it, opens a dialog that asks for the code, sends it to `/v1/admin/step-up`, and repeats the action once. A wrong code is `two_factor_failed`, shown in the dialog.
- Every step-up, successful or not, is logged at info level with the user id and the outcome (never the code), and a successful one is an admin audit entry (`admin.step_up`, permission `overview.read`).

## Options considered

- **Write the audit entry after the change, and retry on failure.** Rejected: a crash between the two still loses the entry, and a retry loop does not make a missing record impossible.
- **Hash addresses with a salt stored next to the hash.** Rejected: a salt in the same table is no protection against someone who has the table, which is the threat.
- **Drop the address hash entirely.** Simpler, but loses the one way to tell that a burst of actions came from one place. Kept, keyed.
- **Step-up on every admin mutation.** Rejected: friction without proportion. The list in §5 is the set that is destructive or changes who has authority.
- **Store the step-up time on the `sessions` row.** Would need a migration on a better-auth table. Redis with a TTL says "fresh for 5 minutes" directly and is already where the api keeps per-person limits.

## Consequences

- An administrative change now fails when its audit entry cannot be written. That is the point; it is also a new way for an admin action to fail, and the error is `internal_error` with the request id, like any other database failure.
- `StudioDeps` gains `auditIpKey`. Every deployment gets keyed hashes at once; setting `ADMIN_AUDIT_IP_KEY` is recommended, not required.
- A role with `admins.write` other than `superadmin` can no longer manage administrators above it.
- Administrators type a code before the actions in §5, at most once per 5 minutes per session.
- Tests that seed administrators and call those actions step up first, through the same route.
