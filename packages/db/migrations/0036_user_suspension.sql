-- 0036 Suspending a user, and when they last signed in (ADR-098 §5). Runs as app_migrator.
--
-- users is a better-auth table (ADR-015). These columns are ours: better-auth never reads or writes
-- them. Suspension is enforced in the session-create hook (no new session for a suspended person,
-- whatever the sign-in method) and on every session read, and suspending deletes the person's
-- sessions in the same transaction.
--
-- Safety: additive. Four nullable columns; nothing existing changes.

alter table users
  add column suspended_at timestamptz,
  add column suspended_by text references users (id) on delete set null,
  add column suspended_reason text check (suspended_reason is null or length(suspended_reason) between 8 and 500),
  -- Set when a session is created. Sessions are deleted on sign-out, so "last sign-in" cannot be
  -- read from them.
  add column last_sign_in_at timestamptz,
  add constraint users_suspension_complete check ((suspended_at is null) = (suspended_reason is null));

create index users_suspended_idx on users (suspended_at) where suspended_at is not null;
