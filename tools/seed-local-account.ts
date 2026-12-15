/**
 * Creates a local account you can sign in with, for manual testing.
 *
 * Public registration is Google only (ADR-078 §9), and a browser cannot complete a real Google
 * round trip against a local stack with no provider credentials. So rather than reopening
 * registration — which would mean testing a product rule that is not the product's — this builds
 * the account through the **real** auth service with `publicRegistration: "open"`, exactly as an
 * account created before registration closed. The password is hashed by better-auth, not by us.
 *
 * It then confirms the address, because `EMAIL_VERIFICATION_ENFORCED_FROM` holds accounts created
 * after 1 December 2026 to a confirmed address before they may own a workspace, and the point here
 * is to test the screens rather than the mail.
 *
 * Local only, and it refuses to run against anything that is not local — see `assertLocal`.
 *
 *   node --import tsx --env-file=.env tools/seed-local-account.ts [email] [password]
 */
import { createAuthService, memoryEmail } from "@wakeel/auth";
import { API_LIMITS } from "@wakeel/config";
import { createDatabase, createWorkspace, sql } from "@wakeel/db";
import Redis from "ioredis";

const env = (name: string): string => {
  const value = process.env[name];
  if (value === undefined || value === "") throw new Error(`${name} is not set. Run with --env-file=.env`);
  return value;
};

/**
 * Refuses to touch anything but a local database.
 *
 * This script creates a usable credential. Pointing it at a deployed environment by accident —
 * a stale shell, the wrong `--env-file` — would plant an account somebody could sign in with, so
 * the host is checked rather than trusted.
 */
function assertLocal(databaseUrl: string): void {
  const host = new URL(databaseUrl).hostname;
  const local = host === "localhost" || host === "127.0.0.1" || host === "::1";
  if (!local) {
    throw new Error(`Refusing to seed an account against ${host}. This script is for a local stack only.`);
  }
}

const databaseUrl = env("DATABASE_URL");
assertLocal(databaseUrl);

const email = process.argv[2] ?? "owner@local.test";
const password = process.argv[3] ?? "local only test password";

const db = createDatabase({ url: databaseUrl });
const redis = new Redis(env("REDIS_URL"), { maxRetriesPerRequest: 2 });

const auth = createAuthService({
  db,
  redis,
  email: memoryEmail(),
  secret: env("AUTH_SECRET"),
  baseUrl: env("API_PUBLIC_URL"),
  studioOrigin: env("STUDIO_ORIGIN"),
  signInFailuresPerMinute: API_LIMITS.signInFailuresPerMinute,
  // Deliberate and local: the running api keeps its google-only rule.
  publicRegistration: "open",
});

const existing = await db.platform.execute<{ id: string }>(sql`select id from users where email = ${email}`);
const already = (existing.rows as { id: string }[])[0];

let userId: string;
if (already !== undefined) {
  userId = already.id;
  process.stdout.write(`Account already exists: ${email}\n`);
} else {
  const { value } = await auth.signUp(
    { name: "Local Owner", email, password },
    { headers: new Headers({ origin: env("STUDIO_ORIGIN") }), ip: "127.0.0.1" },
  );
  userId = value.user.id;
  process.stdout.write(`Created ${email}\n`);
}

// Confirmed, so the verification gate does not stand between you and a workspace.
await db.platform.execute(sql`update users set email_verified = true where id = ${userId}`);

const memberships = await db.platform.execute<{ n: number }>(
  sql`select count(*)::int as n from memberships where user_id = ${userId}`,
);
if (((memberships.rows as { n: number }[])[0]?.n ?? 0) === 0) {
  const { workspace } = await createWorkspace(db, {
    name: "Local workspace",
    slug: `local-${userId.slice(-8)}`,
    ownerUserId: userId,
  });
  process.stdout.write(`Workspace ${workspace.slug} (${workspace.id})\n`);
} else {
  process.stdout.write("Workspace already present\n");
}

process.stdout.write("\nSign in at the Studio with:\n");
process.stdout.write(`  email    ${email}\n`);
process.stdout.write(`  password ${password}\n`);

await redis.quit();
await db.close();
