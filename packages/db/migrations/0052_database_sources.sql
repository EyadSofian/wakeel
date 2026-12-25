-- 0052 Databases as sources (ADR-137). Runs as app_migrator.
--
-- A customer's own database becomes a connection, and its rows a knowledge source that is synced on a
-- schedule like SharePoint. The password stays sealed on the connection; a source names the connection.
--
-- Safety: additive; both checks only gain a value, and the old lookup is left for the running release.

alter table integration_connections
  drop constraint integration_connections_provider_check,
  add constraint integration_connections_provider_check
    check (provider in ('odoo', 'google_sheets', 'zoho_crm', 'email', 'database'));

alter table kb_sources drop constraint kb_sources_kind_check;
alter table kb_sources
  add constraint kb_sources_kind_check
    check (kind in ('file', 'url', 'sitemap', 'crawl', 'text', 'sharepoint', 'database'));

-- The migrator cannot replace a function app_lookup owns, so the scheduled re-sync moves to a new one.
create function lookup.kb_sources_due_v3(p_now timestamptz, p_limit integer)
returns table (source_id text, workspace_id text)
language sql stable security definer
set search_path = pg_catalog, public
as $$
  select s.id, s.workspace_id
  from public.kb_sources s
  where s.schedule is not null
    and s.kind in ('url', 'sitemap', 'crawl', 'sharepoint', 'database')
    -- A sync that has been running for an hour is assumed dead and may start again.
    and (s.status <> 'syncing' or s.updated_at < p_now - interval '1 hour')
    and (s.last_synced_at is null or s.last_synced_at + s.schedule <= p_now)
  order by s.last_synced_at nulls first
  limit p_limit
$$;

revoke all on function lookup.kb_sources_due_v3(timestamptz, integer) from public;
grant execute on function lookup.kb_sources_due_v3(timestamptz, integer) to app_rw;
alter function lookup.kb_sources_due_v3(timestamptz, integer) owner to app_lookup;
