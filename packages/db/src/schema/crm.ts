import { sql } from "drizzle-orm";
import { bigint, boolean, date, integer, jsonb, numeric, pgTable, text, timestamp } from "drizzle-orm/pg-core";

/** Drizzle mirrors of migration 0043 (ADR-115). The SQL file is the source of truth. */
const at = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });
const emptyObject = sql`'{}'::jsonb`;
const emptyArray = sql`'{}'`;

export const companies = pgTable("companies", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id").notNull(),
  name: text("name").notNull(),
  domain: text("domain"),
  industry: text("industry"),
  city: text("city"),
  countryCode: text("country_code"),
  searchText: text("search_text").notNull().default(""),
  createdAt: at("created_at").notNull().defaultNow(),
  updatedAt: at("updated_at").notNull().defaultNow(),
});

export const labels = pgTable("labels", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id").notNull(),
  name: text("name").notNull(),
  colour: text("colour").notNull().default("neutral"),
  appliesTo: text("applies_to").notNull().default("both"),
  revision: integer("revision").notNull().default(0),
  createdAt: at("created_at").notNull().defaultNow(),
});

export const recordLabels = pgTable("record_labels", {
  workspaceId: text("workspace_id").notNull(),
  entity: text("entity").notNull(),
  recordId: text("record_id").notNull(),
  labelId: text("label_id").notNull(),
});

export const customFieldDefs = pgTable("custom_field_defs", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id").notNull(),
  entity: text("entity").notNull(),
  key: text("key").notNull(),
  label: text("label").notNull(),
  labelAr: text("label_ar"),
  type: text("type").notNull(),
  options: text("options").array().notNull().default(emptyArray),
  required: boolean("required").notNull().default(false),
  archived: boolean("archived").notNull().default(false),
  createdAt: at("created_at").notNull().defaultNow(),
});

export const pipelines = pgTable("pipelines", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id").notNull(),
  name: text("name").notNull(),
  isDefault: boolean("is_default").notNull().default(false),
  archived: boolean("archived").notNull().default(false),
  revision: integer("revision").notNull().default(0),
  createdAt: at("created_at").notNull().defaultNow(),
  updatedAt: at("updated_at").notNull().defaultNow(),
});

export const pipelineStages = pgTable("pipeline_stages", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id").notNull(),
  pipelineId: text("pipeline_id").notNull(),
  name: text("name").notNull(),
  nameAr: text("name_ar"),
  kind: text("kind").notNull(),
  position: integer("position").notNull(),
  probability: integer("probability"),
  requirements: text("requirements").array().notNull().default(emptyArray),
  archived: boolean("archived").notNull().default(false),
});

export const lostReasons = pgTable("lost_reasons", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id").notNull(),
  code: text("code").notNull(),
  label: text("label").notNull(),
  labelAr: text("label_ar").notNull(),
  active: boolean("active").notNull().default(true),
});

export const deals = pgTable("deals", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id").notNull(),
  revision: integer("revision").notNull().default(0),
  contactId: text("contact_id").notNull(),
  companyId: text("company_id"),
  pipelineId: text("pipeline_id").notNull(),
  stageId: text("stage_id").notNull(),
  status: text("status").notNull().default("open"),
  title: text("title").notNull(),
  valueMinor: bigint("value_minor", { mode: "number" }),
  currency: text("currency"),
  expectedCloseOn: date("expected_close_on", { mode: "string" }),
  ownerMemberId: text("owner_member_id").notNull(),
  nextStep: text("next_step"),
  nextStepDueAt: at("next_step_due_at"),
  noNextStepReason: text("no_next_step_reason"),
  lostReasonCode: text("lost_reason_code"),
  lostNote: text("lost_note"),
  sourceThreadId: text("source_thread_id"),
  customFields: jsonb("custom_fields").notNull().default(emptyObject),
  createdBy: text("created_by"),
  createdAt: at("created_at").notNull().defaultNow(),
  updatedAt: at("updated_at").notNull().defaultNow(),
  closedAt: at("closed_at"),
});

export const dealLineItems = pgTable("deal_line_items", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id").notNull(),
  dealId: text("deal_id").notNull(),
  position: integer("position").notNull(),
  description: text("description").notNull(),
  quantity: numeric("quantity", { precision: 9, scale: 2, mode: "number" }).notNull(),
  unitPriceMinor: bigint("unit_price_minor", { mode: "number" }).notNull(),
  discountPercent: numeric("discount_percent", { precision: 5, scale: 2, mode: "number" }).notNull().default(0),
  totalMinor: bigint("total_minor", { mode: "number" }).notNull(),
});

export const dealStageChanges = pgTable("deal_stage_changes", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id").notNull(),
  dealId: text("deal_id").notNull(),
  fromStageName: text("from_stage_name"),
  toStageName: text("to_stage_name").notNull(),
  fromStatus: text("from_status").notNull(),
  toStatus: text("to_status").notNull(),
  actorMemberId: text("actor_member_id"),
  source: text("source").notNull(),
  reason: text("reason"),
  at: at("at").notNull().defaultNow(),
});

export const dealNotes = pgTable("deal_notes", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id").notNull(),
  dealId: text("deal_id").notNull(),
  authorMemberId: text("author_member_id").notNull(),
  body: text("body").notNull(),
  createdAt: at("created_at").notNull().defaultNow(),
});

export const tasks = pgTable("tasks", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id").notNull(),
  revision: integer("revision").notNull().default(0),
  title: text("title").notNull(),
  description: text("description"),
  type: text("type").notNull().default("follow_up"),
  priority: text("priority").notNull().default("normal"),
  dueAt: at("due_at"),
  remindAt: at("remind_at"),
  reminderFiredAt: at("reminder_fired_at"),
  assigneeMemberId: text("assignee_member_id").notNull(),
  dealId: text("deal_id"),
  contactId: text("contact_id"),
  threadId: text("thread_id"),
  messageId: text("message_id"),
  status: text("status").notNull().default("open"),
  outcome: text("outcome"),
  createdBy: text("created_by"),
  createdAt: at("created_at").notNull().defaultNow(),
  completedAt: at("completed_at"),
  completedBy: text("completed_by"),
  updatedAt: at("updated_at").notNull().defaultNow(),
});
