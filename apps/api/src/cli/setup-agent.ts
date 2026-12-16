/**
 * Ops CLI: finish an imported v2 agent without a Studio session. Runs inside the api container on
 * the host, after `import-agent.ts`:
 *
 *   SETUP_SECRET_<NAME>=<value> … node --import tsx src/cli/setup-agent.ts <setup.json>
 *
 * `setup.json`: `{ workspaceId, botId, ownerEmail, secrets: ["NAME", …], publishLabel, connectionName }`.
 * It stores each named secret (its value from `SETUP_SECRET_<NAME>`, never from the file) for the
 * draft and production environments, publishes the draft, creates a production Bridge connection
 * with no webhook (the caller waits for replies), and issues one Bridge key. The key is printed once
 * on stdout and stored only as a hash, exactly as the Studio does. Every write goes through
 * `withWorkspace`, the same repository functions as the api, and leaves an audit entry.
 */
import { readFileSync } from "node:fs";
import { generateKey } from "@wakeel/auth";
import { rotateSigningSecrets } from "@wakeel/bridge";
import { commonEnv, databaseEnv, loadConfigOrExit, masterKeyEnv } from "@wakeel/config";
import {
  createBridgeConnection,
  createDatabase,
  insertApiKey,
  publishAgent,
  putConfigValue,
  setSigningSecrets,
  sql,
} from "@wakeel/db";
import { audit } from "@wakeel/telemetry";
import { z } from "zod";

const Setup = z.object({
  workspaceId: z.string().startsWith("ws_"),
  botId: z.string().startsWith("bot_"),
  ownerEmail: z.string().email(),
  secrets: z.array(z.string().regex(/^[A-Z][A-Z0-9_]{1,63}$/)).default([]),
  publishLabel: z.string().min(1).max(80),
  connectionName: z.string().min(1).max(80),
});

async function main(): Promise<void> {
  const path = process.argv[2];
  if (!path) throw new Error("Usage: setup-agent.ts <setup.json>");
  const setup = Setup.parse(JSON.parse(readFileSync(path, "utf8")));
  const values = setup.secrets.map((name) => {
    const value = process.env[`SETUP_SECRET_${name}`];
    if (!value) throw new Error(`Set SETUP_SECRET_${name}; secret values never come from the file.`);
    return { name, value };
  });
  const config = loadConfigOrExit({ ...commonEnv, ...databaseEnv, ...masterKeyEnv });
  if (!config) return;
  const keyring = {
    current: { version: config.masterKeyVersion, key: config.masterKey.reveal() },
    previous: config.previousMasterKeys.reveal(),
  };
  const db = createDatabase({ url: config.databaseUrl, maxConnections: 2, applicationName: "setup-agent" });
  // A system entry carries no actor id (audit_log check: system ⇔ actor_id is null).
  const actor = { type: "system" as const };

  const result = await db.withWorkspace(setup.workspaceId, async (tx) => {
    const owner = await tx.execute(
      sql`select u.id from memberships m join users u on u.id = m.user_id where lower(u.email) = lower(${setup.ownerEmail})`,
    );
    const ownerId = owner.rows[0]?.["id"];
    if (typeof ownerId !== "string") throw new Error(`${setup.ownerEmail} is not a member of this workspace`);

    for (const { name, value } of values) {
      for (const env of ["draft", "production"] as const) {
        await putConfigValue(tx, keyring, {
          workspaceId: setup.workspaceId,
          botId: setup.botId,
          env,
          key: name,
          value,
          isSecret: true,
          userId: ownerId,
        });
      }
      await audit(tx, actor, {
        action: "config_var.set",
        target: { type: "bot", id: setup.botId },
        meta: { key: name, env: "both", secret: true },
      });
    }

    const version = await publishAgent(tx, { botId: setup.botId, label: setup.publishLabel, userId: ownerId });
    await audit(tx, actor, {
      action: "bot.published",
      target: { type: "bot", id: setup.botId },
      meta: { versionId: version.id, number: version.number, label: version.label, kind: "agent" },
    });

    const connection = await createBridgeConnection(tx, {
      botId: setup.botId,
      name: setup.connectionName,
      target: "production",
      subscribedEvents: [],
    });
    const rotation = rotateSigningSecrets([]);
    await setSigningSecrets(tx, keyring, {
      workspaceId: setup.workspaceId,
      connectionId: connection.id,
      secrets: rotation.secrets,
    });
    await audit(tx, actor, {
      action: "connection.created",
      target: { type: "connection", id: connection.id },
      meta: { name: setup.connectionName, target: "production", webhook: false },
    });

    const { key, prefix, secretHash } = generateKey("bridge");
    const record = await insertApiKey(tx, {
      kind: "bridge",
      name: `${setup.connectionName} key`,
      prefix,
      secretHash,
      scopes: [],
      botId: setup.botId,
      connectionId: connection.id,
      createdBy: ownerId,
    });
    await audit(tx, actor, {
      action: "api_key.created",
      target: { type: "api_key", id: record.id },
      meta: { name: record.name, prefix: `wk_bridge_${record.prefix}`, connectionId: connection.id },
    });
    return { version: version.number, connectionId: connection.id, key };
  });
  // The key is shown once, like the Studio's dialog; only its hash is stored.
  process.stdout.write(
    `${JSON.stringify({ published: result.version, connectionId: result.connectionId, bridgeKey: result.key })}\n`,
  );
  await db.close();
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
});
