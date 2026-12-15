-- 0031 End-user access groups (ADR-087 §4, build-plan 8.21). Runs as app_migrator.
--
-- The groups a tenant's server says its user belongs to, sent over the Bridge with the Bridge key.
-- A dedicated column, not an attribute: attributes are readable by the bot and the model, and nothing
-- a model writes may widen what a search can see. Knowledge search matches these against
-- kb_documents.access_groups inside SQL. end_users keeps its RLS and policy unchanged.

alter table end_users
  add column access_groups text[] not null default '{}' check (cardinality(access_groups) <= 50);
