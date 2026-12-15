-- 0032 SharePoint knowledge sources (ADR-087 §6, build-plan 8.20). Runs as app_migrator.
--
-- A new source kind, re-synced on schedule like url, sitemap and crawl. The
-- source's config names a workspace secret for the Entra app's client secret; the secret itself stays
-- sealed in workspace_secrets.

alter table kb_sources drop constraint kb_sources_kind_check;
alter table kb_sources
  add constraint kb_sources_kind_check check (kind in ('file', 'url', 'sitemap', 'crawl', 'text', 'sharepoint'));

-- The migrator cannot replace lookup.kb_sources_due (app_lookup owns it), so the scheduled re-sync
-- moves to a new lookup with SharePoint included; the old one is left unused.
create function lookup.kb_sources_due_v2(p_now timestamptz, p_limit integer)
returns table (source_id text, workspace_id text)
language sql stable security definer
set search_path = pg_catalog, public
as $$
  select s.id, s.workspace_id
  from public.kb_sources s
  where s.schedule is not null
    and s.kind in ('url', 'sitemap', 'crawl', 'sharepoint')
    -- A sync that has been running for an hour is assumed dead and may start again.
    and (s.status <> 'syncing' or s.updated_at < p_now - interval '1 hour')
    and (s.last_synced_at is null or s.last_synced_at + s.schedule <= p_now)
  order by s.last_synced_at nulls first
  limit p_limit
$$;

revoke all on function lookup.kb_sources_due_v2(timestamptz, integer) from public;
grant execute on function lookup.kb_sources_due_v2(timestamptz, integer) to app_rw;
alter function lookup.kb_sources_due_v2(timestamptz, integer) owner to app_lookup;
