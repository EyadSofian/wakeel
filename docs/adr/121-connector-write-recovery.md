# ADR-121 — Recover connector writes after an uncertain provider response

**Status: accepted by Eyad in writing.** Prevent a repeat write when the provider outcome is uncertain and verify the result first.

## Context

ADR-120 §2 introduces tools that append rows, create CRM records and add notes. Architecture §4.4 and ADR-079 §1 allow replay after a worker crash, and ADR-079 gives tools a stable call idempotency key. The [Sheets append API](https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets.values/append) documents the target range and a values payload. It provides no documented per-request deduplication parameter. [Zoho upsert](https://www.zoho.com/crm/developer/docs/api/v8/upsert-records.html) checks business fields for duplicates and may update an existing record. It has different semantics from Create and Add note.

Provider processing and the local checkpoint cannot commit atomically. After a timeout or process crash, the worker may be unable to tell whether the provider applied a write.

This decision applies to worker dispatch in 46.3 and to real write-card verification in 46.4 and 46.5.

## Options

1. Send the existing call key to providers and permit the worker to replay writes. This depends on every action supporting upstream deduplication and exposes Sheets append to duplicate rows.
2. Persist a per-call record before sending write requests. If execution becomes uncertain, surface the uncertainty and require verification at the provider. This may leave a write that failed to reach the provider for manual follow-up.
3. Use provider-specific reconciliation for all writes. This requires finding by a stable identifier at each destination, including customer-managed Sheets ranges and CRM modules. Each action needs its own rules for collisions and lookup permissions.

## Recommendation

Adopt option 2 as the common runtime rule. Support option 3 for individual actions only after documenting and testing their reconciliation semantics.

- Use the existing stable tool call identity, scoped to the workspace and bound to the configured action, connection and validated input. Use a fingerprint to detect changed input on replay.
- Commit the claim before dispatching through egress. Make claims unique in Postgres, use the existing workspace transaction and forced RLS pattern, and perform the outbound request outside the transaction.
- Record outcomes under the same claim. Replay a confirmed result using its validated, redacted output. Keep only the metadata and output needed to resume the turn. Retain the claim for as long as its checkpoint can be replayed.
- If a response or checkpoint is lost after dispatch, report an explicit uncertain outcome to the builder and the trace. Block dispatch for the same call or an identical configured action and input while the claim is unresolved, including when the model chooses another call ID. Verification at the provider comes before a builder-approved new attempt.
- Read-only actions follow the existing retry policy. The write-approval rules and connection ownership in ADR-120 still apply.

## Consequences

- A timeout can leave an action pending verification. The run timeline needs a status and a fix that explains where to look.
- The claim requires a tenant-scoped migration and tests covering concurrent execution, worker recovery, workspace isolation, and credential redaction.
- A provider sandbox test should create synthetic fixtures, perform the configured read and write through the Wakeelk runtime, and confirm the provider shows the expected result. Deterministic tests cover successful provider writes whose response is lost.
