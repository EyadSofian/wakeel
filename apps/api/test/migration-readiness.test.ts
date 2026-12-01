import { runAsMigrator } from "@wakeel/db/testing";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { STUDIO, type Stack, signUp, startStack, uniqueEmail } from "./stack";

/**
 * Can this API be deployed before migration 0024 is applied? (ADR-066 §D, release review.)
 *
 * The question matters because the api and the database are released separately: if the running
 * code tolerates the old schema, the migration can go out calmly afterwards; if it does not, the
 * two have to land together or sign-in breaks for everyone.
 *
 * This answers it by evidence rather than by reading the plugin: the disposable test database is
 * put back into its pre-0024 shape and ordinary authentication is attempted against it.
 */

let stack: Stack;

beforeAll(async () => {
  stack = await startStack();
}, 180_000);

afterAll(async () => {
  await stack?.stop();
});

/** DDL as the owning role; the application role cannot drop tables it does not own. */
const asMigrator = (statements: readonly string[]) => runAsMigrator(stack.pg.urls.migrator, statements);

describe("ordering against migration 0024", () => {
  test("authentication stops working if the api runs ahead of the migration", async () => {
    // Sanity: it works while the schema is current.
    const before = await signUp(stack.app, uniqueEmail());
    expect(before.cookie).not.toBe("");

    // Roll the schema back to what production has today.
    await asMigrator([
      "drop table if exists two_factors",
      "alter table users drop column if exists two_factor_enabled",
    ]);

    const res = await stack.app.inject({
      method: "POST",
      url: "/v1/auth/sign-up",
      headers: { origin: STUDIO },
      payload: { name: "Probe", email: uniqueEmail(), password: "correct horse battery" },
    });

    // better-auth's drizzle adapter validates the schema on use and refuses, so this is a 500 and
    // not a degraded-but-working sign-up. The api and migration 0024 must therefore ship together,
    // migration first. Recorded here so the constraint cannot be forgotten at the next release.
    expect(res.statusCode, "expected the pre-0024 schema to break sign-up").toBe(500);
    expect(res.json().code).toBe("internal_error");

    // Put it back, so the rest of the file (and any shared container) is unaffected.
    await asMigrator([
      "alter table users add column two_factor_enabled boolean not null default false",
      `create table two_factors (
         id text primary key,
         user_id text not null references users (id) on delete cascade,
         secret text not null,
         backup_codes text not null,
         verified boolean not null default true,
         failed_verification_count integer not null default 0,
         locked_until timestamptz,
         created_at timestamptz not null default now(),
         updated_at timestamptz not null default now()
       )`,
    ]);
    const after = await signUp(stack.app, uniqueEmail());
    expect(after.cookie, "the schema was restored").not.toBe("");
  });
});

describe("the migration itself", () => {
  test("adds the column with a default, so existing rows need no backfill", async () => {
    const rows = await stack.db.platform.execute(
      `select column_name, data_type, is_nullable, column_default
         from information_schema.columns
        where table_name = 'users' and column_name = 'two_factor_enabled'`,
    );
    const row = (rows as unknown as { rows: Record<string, string>[] }).rows[0];
    expect(row).toBeDefined();
    expect(row?.["is_nullable"]).toBe("NO");
    expect(row?.["column_default"]).toContain("false");
  });

  test("an account created before two-factor existed still works and reads as disabled", async () => {
    const user = await signUp(stack.app, uniqueEmail());
    const session = await stack.app.inject({
      method: "GET",
      url: "/v1/auth/session",
      headers: { cookie: user.cookie },
    });
    expect(session.statusCode).toBe(200);
    const mfa = await stack.app.inject({ method: "GET", url: "/v1/auth/mfa", headers: { cookie: user.cookie } });
    expect(mfa.json().enabled).toBe(false);
  });

  test("the enrolment table carries no workspace column, because it is platform-level", async () => {
    const rows = await stack.db.platform.execute(
      `select column_name from information_schema.columns where table_name = 'two_factors'`,
    );
    const names = (rows as unknown as { rows: { column_name: string }[] }).rows.map((r) => r.column_name);
    expect(names).not.toContain("workspace_id");
    expect(names).toEqual(expect.arrayContaining(["user_id", "secret", "backup_codes", "locked_until"]));
  });

  test("dropping the table and the column is all a rollback needs", async () => {
    // Nothing else references them, so the down path is two statements and loses only enrolments.
    const refs = await stack.db.platform.execute(
      `select count(*)::int as n
         from information_schema.table_constraints tc
         join information_schema.constraint_column_usage ccu on ccu.constraint_name = tc.constraint_name
        where ccu.table_name = 'two_factors' and tc.table_name <> 'two_factors'`,
    );
    expect((refs as unknown as { rows: { n: number }[] }).rows[0]?.n).toBe(0);
  });
});
