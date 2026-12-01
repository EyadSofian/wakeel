/** `pnpm db:inspect`: prints a read-only report of the schema the database is actually in. */
import { loadConfigOrExit, migratorDatabaseEnv } from "@wakeel/config";
import pg from "pg";
import { formatSchemaReport, inspectSchema } from "../inspect";

const config = loadConfigOrExit(migratorDatabaseEnv);
if (config) {
  const client = new pg.Client({
    connectionString: config.migratorDatabaseUrl.reveal(),
    application_name: "wakeel-inspect",
  });
  await client.connect();
  try {
    process.stdout.write(`${formatSchemaReport(await inspectSchema(client))}\n`);
  } catch (e) {
    process.stderr.write(`${e instanceof Error ? e.message : String(e)}\n`);
    process.exitCode = 1;
  } finally {
    await client.end();
  }
}
