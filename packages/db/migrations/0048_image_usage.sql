-- ADR-120 §2: generated images are metered as their own usage kind, counted per image, and never as
-- conversations. The checks are replaced, not loosened: every other kind and unit stays as it was.
alter table usage_events drop constraint usage_events_kind_check;
alter table usage_events add constraint usage_events_kind_check check (kind in ('conversation', 'llm_tokens',
  'embedding_tokens', 'rerank_units', 'code_ms', 'kb_storage_bytes', 'table_rows', 'webhook_deliveries', 'images'));
alter table usage_events drop constraint usage_events_unit_check;
alter table usage_events add constraint usage_events_unit_check check (unit in ('tokens', 'units', 'ms', 'bytes',
  'rows', 'deliveries', 'conversations', 'images'));

alter table usage_daily drop constraint usage_daily_kind_check;
alter table usage_daily add constraint usage_daily_kind_check check (kind in ('conversation', 'llm_tokens',
  'embedding_tokens', 'rerank_units', 'code_ms', 'kb_storage_bytes', 'table_rows', 'webhook_deliveries', 'images'));
