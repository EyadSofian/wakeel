# Data deletion: what the platform can actually do

Audited against the tree on 2026-12-01. The owner approved "30 days after account termination, **subject to technical verification**". This is that verification. It did not pass as stated, so the published promise is reshaped rather than published as proposed. The typed result is `dataDeletion` in `apps/marketing/src/content/commercial.ts`.

## Verdict

**A 30-day automatic deletion on termination cannot be promised.** Nothing happens when a subscription ends, because there is no deletion path for a termination to trigger.

**Deletion within 30 days of a written request can be promised,** and that is what the privacy policy now says. Object keys are workspace-prefixed, so an operator can remove a workspace's rows and its stored files deliberately. It is manual work, and at pilot scale that is honest.

## What was inspected, and what it does

| Layer | Deleted today | Evidence |
|---|---|---|
| Whole workspace | **No. No mechanism exists.** | `apps/api/src/routes/workspaces.ts` serves `GET`, `POST`, `GET /:id`, `PATCH /:id`. There is no `DELETE`. |
| User account | **No. No mechanism exists.** | No `delete-user` route; better-auth's own `/v1/auth/delete-user` is deliberately unreachable (`apps/api/test/oauth.test.ts` asserts it 404s). |
| Conversations, messages, turns, inbound events | **Never deleted.** | `PLAN_DEFAULTS.conversationRetentionDays` is `90` in `packages/config/src/limits.ts` and is referenced **nowhere else in the tree**. It is a number nobody reads. |
| Trace spans | **Yes, 30 days by default.** | `apps/worker/src/turn/trace-retention.ts` → `expireTraceSpans`, scheduled hourly in `apps/worker/src/main.ts` (`trace-retention`, `every: 60 * 60 * 1000`). Per-plan override via the `spanRetention` operator variable. |
| Trace payloads in object storage | **Yes, with the spans.** | Same worker: rows go to `trace_payload_deletions`, the worker calls `store.delete(key)` and only acknowledges keys it actually removed. Keys are checked against `traces/<workspaceId>/` before deletion. |
| Uploaded files and KB sources in object storage | **Never deleted.** | `trace-retention.ts` is the **only** caller of `store.delete` in `apps/` outside the in-memory test double. `packages/db/src/repos/files.ts` has no delete. |
| KB documents and chunks | Cascade only. | `on delete cascade` from `kb_sources` and `knowledge_bases` (`0015_kb.sql`). Deleting a source removes its rows — and leaves its stored file behind, per the row above. |
| Bots, versions, tables, rows | Cascade on bot delete. | `DELETE /v1/bots/:botId` exists and is audited; foreign keys cascade on `(bot_id, workspace_id)`. |
| Redis | Short-lived only. | Rate-limit counters carry a windowed `expire`; BullMQ jobs are `removeOnComplete`. No durable personal data. |
| Postgres backups | **No scheduled backup at all.** | `docs/runbooks/deploy-railway.md` §3: "The Postgres volume has no scheduled backup yet." One manual snapshot exists, `002e9ea0-6769-48d5-a7f3-1b005c4411ff`, taken for the auth release; `docs/runbooks/auth-release-readiness.md` records it as the first the volume has ever had. |
| Logs and traces in telemetry | Not audited here. | Out of scope for this pass; secrets are redacted, but log retention was not established and is not promised. |

## Why the approved wording could not be published

Three separate problems, in order of severity:

1. **Termination triggers nothing.** "30 days after account termination" names an event the system does not observe. There is no account closure, no workspace deletion, and nothing watching a lapsed subscription. A promise hung on that event would simply never fire.
2. **Uploaded files would survive.** Even with a deletion routine, nothing today removes a workspace's stored files — only trace payloads. A customer told their content was deleted would still have their uploaded PDFs in object storage.
3. **Backups would survive, and for an unknown period.** There is no scheduled backup, so there is no retention schedule to state. The one manual snapshot predates any deletion and would still hold whatever was in it. Claiming data is gone while a snapshot holds it is the kind of statement that turns a policy into a misrepresentation.

## What is published instead

From `dataDeletion`:

- **Traces**: deleted automatically after the retention period, 30 days by default. True and verified.
- **Everything else**: kept while the workspace exists; deleted **within 30 days of a written request** to `contact@wakeelk.org`.
- **Ending a subscription does not delete content by itself.** Stated positively, with the reason — so a customer does not lose content by letting a plan lapse — rather than left as an omission.
- **Backup copies may persist** for a period after deletion, and records required for tax or accounting are kept as long as the law requires. No figure is given, because `dataDeletion.backupRetentionDays` is unset.

`apps/marketing/src/content/legal.test.ts` fails if the text ever claims automatic deletion while `automaticOnTermination` is false, implies self-service deletion while no route exists, drops the backup disclosure, or publishes a backup retention figure while none is set.

## To make the owner's original promise true

Four pieces of work, in order. None is large; together they are a task, not an afternoon.

1. **`DELETE /v1/workspaces/:workspaceId`**, `owner` only, audited, with a confirmation. Rows cascade from `workspaces` already.
2. **Object-storage cleanup on workspace delete.** Keys are `ws/<workspaceId>/files/<fileId>` and `traces/<workspaceId>/...`, so a prefix delete is enough. It needs the same pending-delete-then-acknowledge pattern `trace-retention.ts` uses, so a failed object delete is retried rather than lost.
3. **Make `conversationRetentionDays` real.** It is declared and unread; a retention job in the same shape as `trace-retention.ts` would honour it, and would also let the privacy policy state a conversation retention period.
4. **A scheduled backup with a stated retention**, which is wanted for its own sake — a production database with no scheduled backup is a bigger problem than this policy. Then `backupRetentionDays` can be set and published.

Steps 1 and 2 turn the request-based promise into a reliable one. Step 4 is what lets the policy state a backup period at all. Until then the wording above is the honest maximum.

## Scope

Read-only audit of the repository. No production database, object store or Railway service was inspected or modified.
