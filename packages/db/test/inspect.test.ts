import pg from "pg";
import { describe, expect, inject, test } from "vitest";
import { formatSchemaReport, inspectSchema, type SchemaReport } from "../src/index";

const urls = inject("db");

let cached: SchemaReport | undefined;
const report = async (): Promise<SchemaReport> => {
  if (cached) return cached;
  const client = new pg.Client({ connectionString: urls.migrator });
  await client.connect();
  try {
    cached = await inspectSchema(client);
    return cached;
  } finally {
    await client.end();
  }
};

const table = async (name: string) => {
  const t = (await report()).tables.find((x) => x.name === name);
  if (!t) throw new Error(`${name} is not in the report`);
  return t;
};

describe("the schema report", () => {
  test("reads as the migrator and accounts for every migration", async () => {
    const r = await report();
    expect(r.role).toBe("app_migrator");
    expect(r.migrations.count).toBe(r.migrations.latest);
    expect(r.migrations.recent.at(-1)?.version).toBe(r.migrations.latest);
  });

  test("renders without leaking the connection string", async () => {
    const text = formatSchemaReport(await report());
    expect(text).toContain("Schema report, read as app_migrator.");
    expect(text).not.toContain("postgres://");
    expect(text).not.toContain("postgresql://");
  });

  test("renders one line per table, so a log rate limit cannot drop the evidence", async () => {
    // A column-by-column report was 500+ lines and Railway dropped 367 of them mid-deployment,
    // losing precisely the tables being verified. The report must stay proportional to the table
    // count, not the column count.
    const r = await report();
    const lines = formatSchemaReport(r).split("\n");
    // title, migration summary, accounts summary, table header, then one line per table.
    expect(lines.length).toBe(4 + r.migrations.recent.length + r.tables.length);
    const totalColumns = r.tables.reduce((n, t) => n + t.columns.length, 0);
    expect(totalColumns).toBeGreaterThan(lines.length);
  });

  test("each table digest is a sha256 that distinguishes different shapes", async () => {
    const r = await report();
    for (const t of r.tables) expect(t.digest).toMatch(/^[0-9a-f]{64}$/);
    const users = r.tables.find((t) => t.name === "users");
    const sessions = r.tables.find((t) => t.name === "sessions");
    expect(users?.digest).not.toBe(sessions?.digest);
  });
});

/**
 * 0024's contract, asserted through the same report a deployment prints, so what is checked after a
 * production migration is checked here first.
 */
describe("what 0024 added", () => {
  test("users.two_factor_enabled is a non-null boolean defaulting to false", async () => {
    const column = (await table("users")).columns.find((c) => c.name === "two_factor_enabled");
    expect(column).toBeDefined();
    expect(column?.type).toBe("boolean");
    expect(column?.notNull).toBe(true);
    expect(column?.default).toBe("false");
  });

  test("two_factors has its key columns and both indexes", async () => {
    const t = await table("two_factors");
    expect(t.columns.map((c) => c.name)).toEqual(
      expect.arrayContaining([
        "id",
        "user_id",
        "secret",
        "backup_codes",
        "verified",
        "failed_verification_count",
        "locked_until",
        "created_at",
        "updated_at",
      ]),
    );
    expect(t.indexes).toEqual(expect.arrayContaining(["two_factors_user_id_key", "two_factors_secret_idx"]));
  });

  test("two_factors carries no workspace_id, so it is deliberately not a tenant table", async () => {
    // Platform tables like users and sessions have to be readable while signing in, before any
    // workspace exists. The migration runner's own RLS check would fail the migration if this
    // table had a workspace_id without the standard policy, so this records the intent.
    const t = await table("two_factors");
    expect(t.columns.map((c) => c.name)).not.toContain("workspace_id");
    expect(t.rlsEnabled).toBe(false);
  });
});

describe("the accounts summary", () => {
  test("counts add up and carry nothing that identifies a person", async () => {
    const r = await report();
    expect(r.accounts.verified + r.accounts.unverified).toBe(r.accounts.total);
    expect(r.accounts.social).toBeLessThanOrEqual(r.accounts.total);
    // It goes into a deployment log, so it may only ever be numbers.
    expect(Object.values(r.accounts).every((v) => typeof v === "number")).toBe(true);
    expect(formatSchemaReport(r)).not.toMatch(/@/);
  });
});
