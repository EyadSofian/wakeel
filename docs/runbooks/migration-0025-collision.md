# Migration 0025 collision: agents (renumbered 0026) and back office

## What happened

On 2026-12-10 at 01:59 UTC the agent tables migration was deployed to production from the unmerged branch `p18-5-studio-v2` as `0025_agents`. Later that day `main` merged ADR-078's `0025_back_office`. The migration runner keys `schema_migrations` by version number and checks each applied file's checksum, so a migrate from `main` would now stop with:

> `0025_back_office.sql changed after it was applied. Revert the edit and put the change in a new migration.`

Nothing is broken today: the back office migration has not been deployed. But the next migrate deploy will refuse to run until this is repaired.

## The fix

1. The agents migration is renumbered to `0026_agents.sql` in the ADR-079 stack (byte-for-byte the same SQL, so the same checksum).
2. Production's record of it is moved from version 25 to 26, in the same maintenance step as the first migrate deploy that carries both `0025_back_office.sql` and `0026_agents.sql` (that is, after the ADR-079 stack is merged to `main`):

```sql
-- As the superuser, in one transaction, immediately before `railway up -s migrate` from main.
begin;
select version, name, checksum from schema_migrations where version in (25, 26);
-- Expect exactly one row: 25 | agents | <checksum of 0026_agents.sql>
update schema_migrations set version = 26 where version = 25 and name = 'agents';
commit;
```

3. Deploy migrate from `main`: it applies `0025_back_office` and finds `0026_agents` already applied with a matching checksum.

Do **not** run step 2 while `main` lacks `0026_agents.sql`: the runner would then stop with `missing_file`. If the back office must ship before the ADR-079 stack is merged, merge a one-file PR adding `0026_agents.sql` to `main` first; the tables are unused by `main`'s code and empty of anything but test drafts.

Owner of the decision: Eyad. Nobody runs the SQL without his written go-ahead.
