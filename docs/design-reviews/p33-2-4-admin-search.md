# Review: p33-2 PR 4, Back Office search (ADR-103 §6)

Screens: Users, Workspaces and Subscriptions lists. No layout change: the search box, the table and the pager look as before, and all 237 existing shots match their baselines. The empty, loading, error and RTL states of those screens are among them (`users`, `workspaces`, `subscriptions`: default, empty, loading, error, rtl, in light and dark at 1440 and 1280).

## What was wrong (audit)
- `ilike '%term%'` took the term as a pattern: searching `_` listed everyone, `%` too, and a trailing `\` made the pattern invalid.
- No index could serve the substring match, so every search read the whole `users` or `workspaces` table.
- The list asked the server on every keystroke.
- Three screens kept their own copy of the same search and cursor state, and of the Previous / Page / Next row.

## Back Office search
- Scope: `packages/db/src/like.ts`, `packages/db/src/repos/admin.ts`, migration `0037_admin_search_trigram.sql`, `packages/ui/src/use-debounced.ts`, BO `lib/use-cursor-paging.ts`, `shell/Pager.tsx` and the three list screens.
- What was changed:
  - `likeContains(term)` escapes `%`, `_` and `\`. Both searches build their filter with it (`userSearchFilter`, `workspaceSearchFilter`).
  - Migration 0037 adds `pg_trgm` and four GIN indexes: `users(email::text)`, `users(name)`, `workspaces(name)`, `workspaces(slug)`.
  - `useDebounced` moved from the Studio into `@wakeel/ui` and the three lists use it (300 ms).
  - A `useCursorPaging(scope)` hook and a `Pager` component replace three copies of the same code, and the audit screen (next PR) will use both.
- Dead code removed: the old `(${search}::text is null or ...)` clauses, the per-keystroke `setCursors([])` resets, three copies of the pager markup, and `apps/studio/src/lib/use-debounced.ts` (moved, not copied).
- Shared code/components improved: `useDebounced` is shared by Studio and Back Office. `Pager` and `useCursorPaging` are BO-wide.
- Functional fixes: search treats a term as text. A new search or filter starts on page one, derived from the scope rather than reset in an effect, so no render pairs a new term with an old cursor.
- Security checks:
  - The term was always a bound parameter, so this is not an injection fix; it stops a user-typed `%`, `_` or `\` changing the meaning of the query.
  - Tests in `admin-search.test.ts` (8): the escape function, `_` and `%` matching literally for users and workspaces, a lone wildcard not matching everyone, a trailing backslash not breaking either list, and Arabic text passing through.
- Performance checks:
  - `EXPLAIN` on the real filter (seq scan disabled, 400 extra rows) shows both indexes used:

    ```
    Bitmap Heap Scan on users x
      Recheck Cond: (((email)::text ~~* '%person 1%'::text) OR (name ~~* '%person 1%'::text))
      ->  BitmapOr
            ->  Bitmap Index Scan on users_email_trgm_idx
            ->  Bitmap Index Scan on users_name_trgm_idx
    Bitmap Heap Scan on workspaces x
      ->  BitmapOr
            ->  Bitmap Index Scan on workspaces_name_trgm_idx
            ->  Bitmap Index Scan on workspaces_slug_trgm_idx
    ```

  - The debounce is tested in the browser: typing "oasis" at 60 ms per key sends exactly one request (`search=oasis`) on each of the three lists. With the debounce set to 0 the same test fails with five requests, so it does check the behaviour.
  - Timing, measured once with a throwaway test on 100,000 generated users (`explain analyze`, the real filter, same container; not kept as a test because milliseconds are machine-dependent):

    | Term | With the trigram index | Sequential scan |
    |---|---|---|
    | `person4242` (address) | 10 ms | 147 ms |
    | `example17` (domain part) | 14 ms | 259 ms |
    | `عيادة 700` (Arabic, name) | 15 ms | 122 ms |
    | `عيادة` (Arabic, 14,000 matches) | 58 ms | 161 ms |

- Notes:
  - A term under three characters has no trigram, so Postgres scans for it; the result is the same.
  - pg_trgm only extracts trigrams from characters the database's locale treats as alphanumeric. Under the test database's `en_US.utf8`, an Arabic word yields trigrams (checked with `show_trgm`) and the table above shows the index used. If production uses the C locale, an Arabic term may find none and fall back to a scan: correct results, slower. I did not check the production locale.
  - `create index` blocks writes to `users` and `workspaces` while it builds; at thousands of rows that is well under a second (stated in the migration).

## Scores

| Gate | Score | Evidence |
|---|---|---|
| Enterprise Quality | 9 | Correct for every typed character, index-backed, one request per pause; limits stated, not hidden. |
| Best Practices | 9 | Parameterised and escaped; derived paging state; filter fragments shared by the query and its plan test. |
| Performance | 9 | Plan proven by test, request count proven by test, 3–18× faster on 100,000 users (least for a term matching 14% of rows), Arabic indexed. The one open item (production locale) changes speed only and is named above. |
| Security | 9 | A typed term can no longer change the pattern; tests cover each special character. |
| DRY | 9 | One debounce hook, one pager, one paging hook, one escape function replace copies. |
| Clean Code | 9 | Filter functions named for what they match; dead clauses removed. |
| Shareable | 9 | `useDebounced` in `@wakeel/ui`, `Pager` and `useCursorPaging` reusable by the audit screen. |
