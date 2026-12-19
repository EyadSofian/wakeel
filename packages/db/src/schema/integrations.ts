import { customType, integer, jsonb, pgTable, text, timestamp } from "drizzle-orm/pg-core";

/** Drizzle mirror of migration 0045 (ADR-120). The SQL file is the source of truth. */
const at = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });
const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => "bytea" });

/** Integration connections; the secrets are sealed and never selected by the listing paths. */
export const integrationConnections = pgTable("integration_connections", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id").notNull(),
  provider: text("provider").notNull(),
  name: text("name").notNull(),
  settings: jsonb("settings").notNull().$type<Record<string, unknown>>(),
  secretsCiphertext: bytea("secrets_ciphertext").notNull(),
  secretsKeyVersion: integer("secrets_key_version").notNull(),
  status: text("status").notNull().default("connected"),
  statusDetail: text("status_detail"),
  lastCheckedAt: at("last_checked_at"),
  revision: integer("revision").notNull().default(0),
  createdBy: text("created_by"),
  createdAt: at("created_at").notNull().defaultNow(),
  updatedAt: at("updated_at").notNull().defaultNow(),
});
