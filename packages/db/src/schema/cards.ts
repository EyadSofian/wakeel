import { integer, jsonb, pgTable, text, timestamp } from "drizzle-orm/pg-core";

/** Drizzle mirror of migration 0044 (ADR-116). The SQL file is the source of truth. */
const at = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });

/** Cards a workspace made (ADR-116); the manifest is parsed with its zod schema on read and write. */
export const agentCards = pgTable("agent_cards", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id").notNull(),
  name: text("name").notNull(),
  category: text("category").notNull(),
  pack: text("pack"),
  status: text("status").notNull().default("draft"),
  version: integer("version").notNull().default(1),
  revision: integer("revision").notNull().default(0),
  manifest: jsonb("manifest").notNull().$type<Record<string, unknown>>(),
  createdBy: text("created_by"),
  createdAt: at("created_at").notNull().defaultNow(),
  updatedAt: at("updated_at").notNull().defaultNow(),
});
