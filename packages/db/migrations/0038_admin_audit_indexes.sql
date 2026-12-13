-- 0038 Indexes for paging and filtering the admin audit log (ADR-103 §7). Runs as app_migrator.
--
-- The list is ordered by (created_at desc, id desc) and filtered by person, workspace, action and
-- date. The person and workspace filters already had (actor, created_at) and (workspace, created_at)
-- indexes; the unfiltered newest page and the action filter had none, so each read and sorted the
-- whole log. The id is part of both keys because it is the tie-break the cursor resumes on.
--
-- Safety: additive. The log is append-only and small; building two indexes blocks inserts for well
-- under a second at thousands of rows (each admin mutation is a single insert).

create index if not exists admin_audit_log_created_idx on admin_audit_log (created_at desc, id desc);
create index if not exists admin_audit_log_action_idx on admin_audit_log (action, created_at desc, id desc);
