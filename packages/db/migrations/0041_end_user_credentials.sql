-- 0041 End-user credentials (ADR-107 §2). Runs as app_migrator.
--
-- The opaque token a host app sends as `user.credential` on the Bridge, to prove to its own API who
-- the user is. HTTP tools forward it in a header that asks for it; the model never sees it. Sealed
-- with the platform keyring (packages/db/src/crypto.ts) and bound to its row through the AAD
-- `end_user_credentials:<workspace>:<end user>`, so a copied ciphertext opens nowhere else.
--
-- Its own table, not a column on end_users: no read of a user can carry it by accident. One row per
-- end user; a newer send replaces it, an expired row is treated as absent.
--
-- Safety: additive.

create table end_user_credentials (
  end_user_id text primary key,
  workspace_id text not null,
  connection_id text not null,
  ciphertext bytea not null,
  key_version integer not null check (key_version >= 1),
  expires_at timestamptz not null,
  updated_at timestamptz not null default now(),
  foreign key (end_user_id, connection_id, workspace_id)
    references end_users (id, connection_id, workspace_id) on delete cascade
);
call app_internal.enable_tenant_rls('end_user_credentials');
