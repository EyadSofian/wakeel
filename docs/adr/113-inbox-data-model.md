# ADR-113: Inbox and contacts data model

**Status:** proposed (2026-12-17).
**Depends on:** ADR-112 (scope), ADR-004 (tenancy), ADR-012 (ids), ADR-005 (Bridge).
**Rules ported from:** Avenor CRM `docs/02-architecture/08-omnichannel-inbox.md` and its Inbox and Crm modules (concepts only, no code).

## Context

The native inbox needs a place for customers (contacts), their identity on each channel, the conversation thread, the unit of work inside it, messages, notes and ownership history. The agent runtime already has `end_users` and `conversations` (migration 0005), tied to a Bridge connection and a bot. Those are the runtime's state and must not become the inbox's storage: a conversation can outlive a bot version, be handled by a person only, and be read by staff who have no access to agent drafts.

## Decision

### 1. Two layers, one link

- **Runtime layer (unchanged):** `bridge_connections`, `end_users`, `conversations`, `turns`, `outbox_events`.
- **Inbox layer (new):** contacts, channels, threads, cycles, messages, notes.
- **The link:** each inbox channel that has an agent gets one *internal* Bridge connection (`bridge_connections.kind = 'inbox'`, no webhook URL; `kind` defaults to `'external'` for every existing row). An inbox thread whose handler is `ai` is mirrored by one runtime `conversation` through that connection: `external_id` is the inbox thread id. The inbox reads agent output from `outbox_events` in process (ADR-114 §3), so webhooks, signing and egress are not used for it.

### 2. Tables (all tenant tables: `workspace_id text not null`, forced RLS, standard policy, two-tenant test, `withWorkspace`)

| Table | Id prefix | Purpose |
|---|---|---|
| `contacts` | `ct` | A person or company contact at **workspace** level. Display name, `phone_e164`, email, preferred language (`ar`, `en`), owner member, consent per channel kind, source (first touch), custom fields JSON, `status` (`active`, `archived`). Unique `(workspace_id, phone_e164)` when set. |
| `inbox_channels` | `chn` | One connected channel account: kind (`web_chat`, `simulator` now; `whatsapp`, `instagram`, `messenger`, `telegram`, `email` later), name, status, settings JSON, encrypted secrets reference (`workspace_secrets`), `agent_id` (nullable: which bot answers), `bridge_connection_id` (nullable), health fields. |
| `channel_identities` | `cid` | A contact's address on one channel: kind-specific key (`external_id`, optional `bsuid`, `phone`, `username`, `email`), display name, `contact_id` (nullable until matched). Unique `(channel_id, external_id)`. |
| `inbox_threads` | `thr` | The permanent transport thread for one identity on one channel. Never split. Holds `last_message_at`, `next_seq`, `window_state` inputs (`last_inbound_at`), `agent_conversation_id` (nullable link to the runtime). |
| `thread_cycles` | `cyc` | The unit of work. Opens on the first inbound message after a resolve. Holds `status`, `handler`, `owner_member_id`, `team_id` (nullable), `opened_at`, `first_response_at`, `first_human_reply_at`, `resolved_at`, `resolved_by`, closing category and summary, `snoozed_until`, `snooze_until_reply`, `ai_paused` (see §4). |
| `inbox_messages` | `imsg` | Immutable, per-thread `seq`. Direction, author type (`customer`, `member`, `agent`, `automation`), kind (`text`, `image`, `file`, `audio`, `location`, `reaction`, `system`), body, `provider_message_id`, reply-to, attachment ids, `cycle_id`. Unique `(thread_id, seq)` and `(channel_id, provider_message_id)`. |
| `outbound_messages` | `iout` | One per send attempt group: `client_key` (idempotent), delivery state (`queued`, `sending`, `sent`, `delivered`, `read`, `failed`, `unknown`, `cancelled`), error code, provider id, monotonic receipts. |
| `inbox_attachments` | `iatt` | Metadata for stored media (`files` table, ADR-039, RustFS). Status `pending`, `stored`, `failed`, `too_large`. |
| `internal_notes` | `inote` | Staff-only notes with @mentions. Own table so no send path can ever read one. |
| `ownership_changes` | `own` | Append-only: who owned a cycle, from, to, reason (`claim`, `assign`, `takeover`, `release`, `handoff`, `routing`, `resume_ai`). |
| `thread_read_states` | `rd` | Per member last-read `seq`. |
| `channel_receipts` | `rcp` | Raw verified webhook payloads, stored before acknowledging (ADR-114 §2). |

Deferred to Phase 42 (named so their ids exist in `ids.ts` early): `teams` (`team`), `routing_rules` (`rr`), `snippets` (`snp`), `follow_up_sequences` (`seq`).

New prefixes in `ids.ts`: `ct`, `chn`, `cid`, `thr`, `cyc`, `imsg`, `iout`, `iatt`, `inote`, `own`, `rd`, `rcp`. The ids test checks them against `common.ts`.

### 3. Conversation cycle, handler and status

- **Status:** `open`, `pending` (waiting for the customer; clocks pause), `snoozed` (until a time, or until the customer replies), `resolved`.
- **Handler** (separate from status): `unassigned`, `member`, `ai`.
- **Transitions:**
  - First inbound message with no open cycle → new cycle. If the channel has an agent, the handler is `ai`; otherwise `unassigned`.
  - A member's reply, claim or takeover → handler `member`, owner set, `ai_paused = true`. Automation stops.
  - Agent handoff (`handoff.requested`) → handler `unassigned`, status `open`, reason and summary written as a system message and a note, ownership change `handoff`.
  - **Resume AI** (explicit, audited) → handler `ai`, `ai_paused = false`. Never automatic.
  - Resolve → asks for a closing category and summary (mandatory or not, per workspace setting); a new inbound message opens the next cycle, sticky to the last owner if still active.
  - Auto-resolve after N hours of silence is recorded as `system`, not a human resolution.
- **One writer per thread:** all state changes for a thread run in one transaction with `select … for update` on the thread row. Retries are safe: every command carries an idempotency key.

### 4. Sending rules (carried over from Avenor, enforced twice: at the API and in the dispatcher)

- Idempotent by `client_key`. A double click or retry never sends twice.
- A provider timeout is `unknown`, not `failed`. Retry of `unknown` needs an explicit confirmation by the member and is audited.
- Before the dispatcher sends anything queued by automation, it re-checks: handler still `ai`, no member took over, no newer inbound message that makes the reply stale, consent, channel window. If any check fails the send becomes `cancelled` with a code. A send the provider already accepted is never shown as retracted.
- Notes are never sent. The composer has a separate Reply and Note tab, and the draft is stored per thread id.

### 5. Contacts, identity and privacy

- A contact is matched to an identity by exact E.164 phone or exact email **only when the channel provider supplies it**. Names never match. A possible match is shown as a suggestion with "Link" and is never applied silently.
- Phone numbers normalise through one function used on write, search and match.
- Consent per channel kind: `granted`, `unknown`, `opted_out`. Arabic and English opt-out keywords (`STOP`, `إلغاء`, `توقف`, `لا ترسل`) set `opted_out`; service replies stay allowed, marketing automation is suppressed.
- Message bodies and contact fields are user text: rendered with `dir="auto"`, never as HTML. Search uses the shared Arabic normalisation (same function at index and query time, `CLAUDE.md` §11).
- Retention: messages and media follow a workspace setting; deleting a contact anonymises its identities and keeps message rows as "deleted contact" so counts stay right.

### 6. Roles and permissions

The four fixed roles stay. Propose a fifth, **`agent`**: staff who work conversations, contacts, deals and tasks but cannot edit bots, keys, billing or members. Permissions added to `packages/auth/src/rbac.ts`:

| Permission | owner | admin | builder | agent | viewer |
|---|---|---|---|---|---|
| `inbox.read` | ✔ | ✔ | ✔ | ✔ | ✔ |
| `inbox.reply` | ✔ | ✔ | ✔ | ✔ |  |
| `inbox.assign` | ✔ | ✔ |  |  |  |
| `inbox.manage_channels` | ✔ | ✔ |  |  |  |
| `contact.read` | ✔ | ✔ | ✔ | ✔ | ✔ |
| `contact.write` | ✔ | ✔ | ✔ | ✔ |  |

A claim by an agent on an unassigned thread needs only `inbox.reply`. Visibility: an `agent` sees threads they own, unassigned threads, and, with `inbox.assign`, all. CRM and task permissions are in ADR-115. Adding a role changes `memberships.role` checks, invitations and the Back Office user screens; that is part of Phase 38.

### 7. Realtime and presence

- Realtime events carry ids and sequence numbers only; the Studio refetches. Transport is SSE per workspace over Redis pub/sub (ADR-114 §6).
- Presence ("Sara is replying") is ephemeral in Redis with a 20 s TTL and is never stored.

## Options considered

- **Reuse `conversations` for the inbox.** Rejected: the runtime row carries a lease, version pinning and engine state; staff queries would load and lock agent state, and a person-only thread would need a fake bot.
- **One row per cycle with messages hanging off it (no thread).** Rejected: the provider window and the customer-visible thread belong to the channel identity, not to a work cycle (Avenor's finding).
- **Contacts per agent.** Rejected by Eyad: workspace level.

## Consequences

- Migration `0042_inbox.sql` (contacts, channels, identities, threads, cycles, messages, outbound, attachments, notes, ownership, read states, receipts) and `0043_bridge_connection_kind.sql`. Forward-only, two-tenant test per table.
- `bridge_connections.kind` is a contract change to the Bridge settings schema: `kind` is read-only in the public API; only the inbox creates `'inbox'` rows.
- The Back Office user and plan screens learn the `agent` role and the new limits.
- Backups already cover Postgres and RustFS (ADR-111); the restore drill must include media.
