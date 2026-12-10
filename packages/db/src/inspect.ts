import { createHash } from "node:crypto";
import type pg from "pg";

/**
 * A read-only report of the shape a database is actually in.
 *
 * This exists so that a migration run leaves evidence rather than just an exit code. Knowing that
 * `migrate` printed `Applied 0024_two_factor` says a transaction committed; it does not show the
 * column landed with the right default, or that the rows that were there before still are. The
 * report is the auditable half of a deployment: it is what a reviewer reads afterwards to confirm
 * the database matches the migration that claimed to change it.
 *
 * Every query here reads catalogue views and row counts. Nothing is written, and no connection
 * string, password or row content is ever included in the output.
 */

export interface ColumnReport {
  name: string;
  type: string;
  notNull: boolean;
  /** The column default as PostgreSQL stores it, or null when there is none. */
  default: string | null;
}

export interface TableReport {
  name: string;
  rows: number;
  rlsEnabled: boolean;
  rlsForced: boolean;
  columns: ColumnReport[];
  indexes: string[];
  /**
   * sha256 over this table's columns and indexes. Two databases that ran the same migrations
   * produce the same digest, so a deployment log can carry one short line per table and a reviewer
   * can still prove the shape matches, rather than printing several hundred lines of columns that
   * a log rate limit will silently drop.
   */
  digest: string;
}

export interface MigrationReport {
  version: number;
  name: string;
  appliedAt: string;
}

/**
 * How many accounts have confirmed their address. Counts only — no address, name or id.
 *
 * Needed to decide what enforcing verification would do to people who already have accounts:
 * turning a gate on is only safe once you know how many are behind it.
 */
export interface AccountsReport {
  total: number;
  verified: number;
  unverified: number;
  /** Accounts whose only credential is an OAuth provider; those arrive already verified. */
  social: number;
}

export interface SchemaReport {
  role: string;
  migrations: { count: number; latest: number; recent: MigrationReport[] };
  tables: TableReport[];
  accounts: AccountsReport;
}

/** Reads the public schema and returns it as data. Read-only. */
export async function inspectSchema(client: pg.Client): Promise<SchemaReport> {
  const role = (await client.query<{ u: string }>("select current_user as u")).rows[0]?.u ?? "unknown";

  const migrations = (
    await client.query<{ version: number; name: string; applied_at: Date }>(
      "select version, name, applied_at from schema_migrations order by version",
    )
  ).rows;

  const tables = (
    await client.query<{ name: string; rls_enabled: boolean; rls_forced: boolean }>(`
      select c.relname as name, c.relrowsecurity as rls_enabled, c.relforcerowsecurity as rls_forced
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'r'
      order by c.relname`)
  ).rows;

  const columns = (
    await client.query<{
      table_name: string;
      column_name: string;
      data_type: string;
      is_nullable: string;
      column_default: string | null;
    }>(`
      select table_name, column_name, data_type, is_nullable, column_default
      from information_schema.columns
      where table_schema = 'public'
      order by table_name, ordinal_position`)
  ).rows;

  const indexes = (
    await client.query<{ tablename: string; indexname: string }>(
      "select tablename, indexname from pg_indexes where schemaname = 'public' order by tablename, indexname",
    )
  ).rows;

  const reports: TableReport[] = [];
  for (const t of tables) {
    // The table names come from pg_class, not from input, so they cannot carry anything injectable;
    // they are quoted anyway because a count cannot be parameterised by identifier.
    const rows = (await client.query<{ n: number }>(`select count(*)::int as n from "${t.name}"`)).rows[0]?.n ?? 0;
    const tableColumns = columns
      .filter((c) => c.table_name === t.name)
      .map((c) => ({
        name: c.column_name,
        type: c.data_type,
        notNull: c.is_nullable === "NO",
        default: c.column_default,
      }));
    const tableIndexes = indexes.filter((i) => i.tablename === t.name).map((i) => i.indexname);
    reports.push({
      name: t.name,
      rows,
      rlsEnabled: t.rls_enabled,
      rlsForced: t.rls_forced,
      columns: tableColumns,
      indexes: tableIndexes,
      digest: tableDigest(tableColumns, tableIndexes),
    });
  }

  const counts = (
    await client.query<{ total: number; verified: number; social: number }>(`
      select
        count(*)::int as total,
        count(*) filter (where email_verified)::int as verified,
        count(*) filter (where exists (
          select 1 from accounts a where a.user_id = u.id and a.provider_id <> 'credential'
        ))::int as social
      from users u`)
  ).rows[0] ?? { total: 0, verified: 0, social: 0 };

  return {
    role,
    accounts: {
      total: counts.total,
      verified: counts.verified,
      unverified: counts.total - counts.verified,
      social: counts.social,
    },
    migrations: {
      count: migrations.length,
      latest: migrations.at(-1)?.version ?? 0,
      recent: migrations.slice(-5).map((m) => ({
        version: m.version,
        name: m.name,
        appliedAt: m.applied_at.toISOString(),
      })),
    },
    tables: reports,
  };
}

/** The canonical form a table's digest is taken over. Order-independent, so it is comparable. */
function tableDigest(columns: ColumnReport[], indexes: string[]): string {
  const canonical = JSON.stringify({
    columns: [...columns]
      .map((c) => [c.name, c.type, c.notNull, c.default ?? null])
      .sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
    indexes: [...indexes].sort(),
  });
  return createHash("sha256").update(canonical).digest("hex");
}

/**
 * Renders a report as the text a deployment log should carry: one line per table.
 *
 * Deliberately compact. An earlier version printed every column of every table and a log rate
 * limit dropped 367 lines of it, which is worse than useless — the detail that was missing was
 * exactly the detail being verified. The digest carries the same proof in 16 characters.
 */
export function formatSchemaReport(report: SchemaReport): string {
  const out: string[] = [];
  out.push(`Schema report, read as ${report.role}.`);
  out.push(`${report.migrations.count} migrations applied, latest ${report.migrations.latest}. Most recent:`);
  for (const m of report.migrations.recent) {
    out.push(`  ${String(m.version).padStart(4, "0")}_${m.name} at ${m.appliedAt}`);
  }
  out.push(
    `accounts: ${report.accounts.total} total, ${report.accounts.verified} verified, ${report.accounts.unverified} unverified, ${report.accounts.social} with a social identity`,
  );
  out.push(`${report.tables.length} tables. name | rows | rls | columns | indexes | digest`);
  for (const t of report.tables) {
    const rls = t.rlsForced ? "forced" : t.rlsEnabled ? "ON-NOT-FORCED" : "none";
    out.push(`  ${t.name} | ${t.rows} | ${rls} | ${t.columns.length} | ${t.indexes.length} | ${t.digest.slice(0, 16)}`);
  }
  return out.join("\n");
}
