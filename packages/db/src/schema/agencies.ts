import { index, pgTable, primaryKey, text, timestamp, unique } from "drizzle-orm/pg-core";

/** ADR-085 §2.4, migration 0028: platform tables read only by the agency authorization path. */
const at = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });

export const agencies = pgTable("agencies", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  homeWorkspaceId: text("home_workspace_id").notNull(),
  ownerUserId: text("owner_user_id").notNull(),
  status: text("status").notNull().default("active"),
  createdAt: at("created_at").notNull().defaultNow(),
  updatedAt: at("updated_at").notNull().defaultNow(),
});

export const agencyMembers = pgTable(
  "agency_members",
  {
    id: text("id").primaryKey(),
    agencyId: text("agency_id").notNull(),
    userId: text("user_id").notNull(),
    role: text("role").notNull(),
    createdAt: at("created_at").notNull().defaultNow(),
    updatedAt: at("updated_at").notNull().defaultNow(),
  },
  (t) => [unique("agency_members_agency_id_user_id_key").on(t.agencyId, t.userId)],
);

export const agencyWorkspaces = pgTable(
  "agency_workspaces",
  {
    workspaceId: text("client_workspace_id").primaryKey(),
    agencyId: text("agency_id").notNull(),
    clientName: text("client_name").notNull(),
    status: text("status").notNull().default("active"),
    createdAt: at("created_at").notNull().defaultNow(),
    updatedAt: at("updated_at").notNull().defaultNow(),
  },
  (t) => [index("agency_workspaces_agency_idx").on(t.agencyId, t.createdAt)],
);

export const agencyMemberAccess = pgTable(
  "agency_member_access",
  {
    agencyMemberId: text("agency_member_id").notNull(),
    workspaceId: text("client_workspace_id").notNull(),
    role: text("role").notNull(),
    createdAt: at("created_at").notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.agencyMemberId, t.workspaceId] })],
);
