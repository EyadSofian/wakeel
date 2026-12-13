-- 0037 Trigram indexes for the Back Office search (ADR-103 §6). Runs as app_migrator.
--
-- The Users and Workspaces lists match a typed term anywhere in a name, an address or a slug
-- (`ilike '%term%'`). A btree cannot serve a pattern with a leading wildcard, so every search read
-- the whole table. pg_trgm's GIN operator class serves exactly that pattern.
--
-- The index expressions are the ones the queries use (`email::text`, because users.email is citext),
-- so the planner can match them. A term shorter than three characters has no trigram and is still
-- answered, by a scan; the result is the same.
--
-- Safety: additive. One trusted extension (app_migrator holds CREATE on the database, which is all a
-- trusted extension needs) and four indexes. CREATE INDEX takes a lock that blocks writes to users
-- and workspaces while it builds; both tables are small (thousands of rows), so that is well under a
-- second. If either grows past millions of rows, build the indexes with CONCURRENTLY outside a
-- migration first and this statement becomes a no-op.

create extension if not exists pg_trgm;

create index if not exists users_email_trgm_idx on users using gin ((email::text) gin_trgm_ops);
create index if not exists users_name_trgm_idx on users using gin (name gin_trgm_ops);
create index if not exists workspaces_name_trgm_idx on workspaces using gin (name gin_trgm_ops);
create index if not exists workspaces_slug_trgm_idx on workspaces using gin (slug gin_trgm_ops);
