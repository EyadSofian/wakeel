import { randomBytes } from "node:crypto";
import { PostgreSqlContainer } from "@testcontainers/postgresql";
import { newId } from "@wakeel/contracts";
import pg from "pg";
import { migrate } from "../migrate";
import { bootstrapDatabase, ROLES, type RolePasswords } from "../roles";

/**
 * Test harness for integration tests against real Postgres (build plan, test levels). Starts one
 * container with the same image as docker-compose.yml, bootstraps the roles, applies every
 * migration, and hands out a connection string per role.
 */

/** Must match docker-compose.yml; a test checks. */
export const TEST_POSTGRES_IMAGE =
  "pgvector/pgvector:0.8.7-pg17-bookworm@sha256:b513c48566e4777cd3370451400000c78eda6a08131d68f4c31d4a76f27bd8fd";

export interface TestDatabaseUrls {
  superuser: string;
  migrator: string;
  rw: string;
  adminRo: string;
  passwords: RolePasswords;
}

export interface StartedTestDatabase {
  urls: TestDatabaseUrls;
  stop(): Promise<void>;
}

const secret = () => randomBytes(18).toString("base64url");

export async function startTestDatabase(): Promise<StartedTestDatabase> {
  const container = await new PostgreSqlContainer(TEST_POSTGRES_IMAGE)
    .withDatabase("wakeel_test")
    .withUsername("postgres")
    .withPassword(secret())
    .start();

  const superuser = container.getConnectionUri();
  const passwords: RolePasswords = { app_migrator: secret(), app_rw: secret(), app_admin_ro: secret() };
  await bootstrapDatabase(superuser, passwords);

  const urls: TestDatabaseUrls = {
    superuser,
    migrator: roleUrl(superuser, { user: ROLES.migrator, password: passwords.app_migrator }),
    rw: roleUrl(superuser, { user: ROLES.rw, password: passwords.app_rw }),
    adminRo: roleUrl(superuser, { user: ROLES.adminRo, password: passwords.app_admin_ro }),
    passwords,
  };
  await migrate(urls.migrator);

  return { urls, stop: async () => void (await container.stop()) };
}

/** Copies a connection string, replacing the user, password or database. */
export function roleUrl(url: string, change: { user?: string; password?: string; database?: string }): string {
  const u = new URL(url);
  if (change.user !== undefined) u.username = change.user;
  if (change.password !== undefined) u.password = change.password;
  if (change.database !== undefined) u.pathname = `/${change.database}`;
  return u.toString();
}

/**
 * Two fresh workspaces, in both orders. Architecture §2.1: every repository test runs as tenant A
 * and as tenant B and asserts the other sees nothing. Use with `describe.each(tenantPairs())`.
 */
export function tenantPairs(): [{ owner: string; other: string }, { owner: string; other: string }] {
  const a = newId("ws");
  const b = newId("ws");
  return [
    { owner: a, other: b },
    { owner: b, other: a },
  ];
}

/**
 * Runs one query as the test container's superuser, which bypasses RLS. For assertions about what is
 * stored (for example that only a hash is in a column), from test files outside packages/db that
 * may not import the driver.
 */
export async function superuserQuery<R extends Record<string, unknown> = Record<string, unknown>>(
  urls: TestDatabaseUrls,
  text: string,
  values: unknown[] = [],
): Promise<R[]> {
  const { default: pg } = await import("pg");
  const client = new pg.Client({ connectionString: urls.superuser });
  await client.connect();
  try {
    return (await client.query<R>(text, values)).rows;
  } finally {
    await client.end();
  }
}

/**
 * Runs DDL as the owning role, for tests that need to reshape a disposable database.
 *
 * The application role deliberately cannot drop or alter tables it does not own, so schema
 * surgery needs the migrator. Raw pg lives here because this is packages/db; the no-raw-pool rule
 * keeps it out of apps.
 */
export async function runAsMigrator(migratorUrl: string, statements: readonly string[]): Promise<void> {
  const client = new pg.Client({ connectionString: migratorUrl });
  await client.connect();
  try {
    for (const sql of statements) await client.query(sql);
  } finally {
    await client.end();
  }
}

/**
 * The database's own clock, as a Date. Rows stamp `now()` themselves (a grant's `granted_at`), so a
 * test that decides "is this live yet?" right after writing one asks the same clock, not the host's:
 * the two can differ by more than the gap between the write and the read when a VM clock drifts.
 */
export async function databaseNow(urls: TestDatabaseUrls): Promise<Date> {
  const rows = await superuserQuery<{ t: Date }>(urls, "select clock_timestamp() as t", []);
  return new Date((rows[0] as { t: Date }).t);
}
