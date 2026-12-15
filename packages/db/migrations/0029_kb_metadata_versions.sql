-- 0029 Knowledge metadata, access groups and document versions (ADR-087 §4–5). Runs as app_migrator.
--
-- Tags narrow a search (folder, space, label). Access groups say who may see a document: an empty
-- list means everyone in the workspace; a non-empty one is matched against the caller's verified
-- groups inside both retrieval legs, never in a prompt. Until callers carry groups, a document with
-- access groups is excluded from every search, so the feature can only hide content, never leak it.

alter table kb_documents
  add column tags text[] not null default '{}' check (cardinality(tags) <= 50),
  add column access_groups text[] not null default '{}' check (cardinality(access_groups) <= 50),
  add column current_version integer check (current_version is null or current_version >= 1);

create index kb_documents_tags_idx on kb_documents using gin (tags);
create index kb_documents_access_groups_idx on kb_documents using gin (access_groups);

-- One row per indexed version of a document. The index stage writes it in the transaction that swaps
-- the chunks, so a search sees the old version or the new one, never a mix; a trace's passage names
-- the version that answered. The last 20 versions per document are kept.
create table kb_document_versions (
  workspace_id text not null,
  document_id text not null,
  version integer not null check (version >= 1),
  content_hash text not null check (content_hash ~ '^[0-9a-f]{64}$'),
  parsed_key text,
  index_version integer not null check (index_version >= 1),
  chunk_count integer not null check (chunk_count >= 0),
  token_count integer not null check (token_count >= 0),
  indexed_at timestamptz not null default now(),
  primary key (workspace_id, document_id, version),
  foreign key (document_id, workspace_id) references kb_documents (id, workspace_id) on delete cascade
);
call app_internal.enable_tenant_rls('kb_document_versions');
