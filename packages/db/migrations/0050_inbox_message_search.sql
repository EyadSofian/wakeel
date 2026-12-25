-- 0050 Search inside inbox messages. Runs as app_migrator.
--
-- The Inbox searched names and the last line as typed, so "الدورة" did not find itself: the search
-- word was normalised and the stored line was not. Each message now keeps its normalised text, made
-- by the same function that normalises the search word (CLAUDE.md §11).
--
-- The column is generated, so existing messages are filled by the rewrite itself, whatever their
-- workspace, with row security left as it is.
--
-- Safety: adding the column rewrites inbox_messages under an exclusive lock.

-- The SQL twin of normalizeArabic (packages/retrieval/src/arabic.ts); a test holds them together.
-- The first class is Unicode's format characters (\p{Cf}), then tashkeel, then tatweel.
create function app_internal.search_text(p_text text) returns text
language sql immutable strict parallel safe
as $$
  select pg_catalog.lower(pg_catalog.translate(
    pg_catalog.regexp_replace(
      pg_catalog.normalize(p_text, 'NFKC'),
      '[\u00AD\u0600-\u0605\u061C\u06DD\u070F\u0890\u0891\u08E2\u180E\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u206F\uFEFF\uFFF9-\uFFFB\U000110BD\U000110CD\U00013430-\U0001343F\U0001BCA0-\U0001BCA3\U0001D173-\U0001D17A\U000E0001\U000E0020-\U000E007F'
      || '\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06DC\u06DF-\u06E4\u06E7\u06E8\u06EA-\u06ED\u08D3-\u08E1\u08E3-\u08FF\u0640]',
      '', 'g'),
    U&'\0622\0623\0625\0671\0672\0673\0649\06CC\06A9\0629\066B\066C\0660\0661\0662\0663\0664\0665\0666\0667\0668\0669\06F0\06F1\06F2\06F3\06F4\06F5\06F6\06F7\06F8\06F9',
    U&'\0627\0627\0627\0627\0627\0627\064A\064A\0643\0647.,01234567890123456789'
  ) collate "und-x-icu")
$$;
grant execute on function app_internal.search_text(text) to app_rw;

alter table inbox_messages
  add column search_text text generated always as (app_internal.search_text(body)) stored;

-- The trigram index on the text was never used: under row security Postgres checks the workspace
-- before it may run a LIKE, so a search reads the workspace's messages. This index keeps it to them,
-- however many other workspaces hold.
drop index inbox_messages_body_idx;
create index inbox_messages_workspace_idx on inbox_messages (workspace_id, thread_id);
