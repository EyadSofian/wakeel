/** `pnpm db:migrate`: applies pending migrations as app_migrator, then the ADR-078 §4 bootstrap grant. */
import { bootstrapAdminEnv, loadConfigOrExit, migratorDatabaseEnv } from "@wakeel/config";
import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import { MigrationError, migrate } from "../migrate";
import { bootstrapSuperadmin } from "../repos/admin";

const config = loadConfigOrExit(migratorDatabaseEnv);
const admin = loadConfigOrExit(bootstrapAdminEnv);
if (config) {
  try {
    const { applied } = await migrate(config.migratorDatabaseUrl.reveal());
    process.stdout.write(applied.length === 0 ? "Already up to date.\n" : `Applied ${applied.join(", ")}.\n`);
    // The first Back Office admin can only come from deployment configuration, never from the API.
    const email = admin?.bootstrapAdminEmail;
    if (email) {
      const pool = new pg.Pool({ connectionString: config.migratorDatabaseUrl.reveal(), max: 1 });
      try {
        const outcome = await bootstrapSuperadmin(drizzle({ client: pool }), email.toLowerCase());
        const said = {
          granted: "Bootstrap admin granted.",
          already: "Bootstrap admin already granted.",
          "no-verified-user": "Bootstrap admin pending: no verified account with that address yet.",
        }[outcome];
        process.stdout.write(`${said}\n`);
      } finally {
        await pool.end();
      }
    }
  } catch (e) {
    process.stderr.write(`${e instanceof MigrationError ? e.message : String(e)}\n`);
    process.exitCode = 1;
  }
}
