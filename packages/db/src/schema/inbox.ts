import { sql } from "drizzle-orm";
import { bigint, boolean, customType, integer, jsonb, pgTable, text, timestamp } from "drizzle-orm/pg-core";

/**
 * Drizzle mirrors of migration 0042 (ADR-113). The SQL file is the source of truth: constraints,
 * composite foreign keys and indexes live there. Every table is tenant-owned and read only inside
 * `withWorkspace`.
 */
const at = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });
const seq = (name: string) => bigint(name, { mode: "number" });
const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => "bytea" });
const emptyObject = sql`'{}'::jsonb`;

export const contacts = pgTable("contacts", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id").notNull(),
  displayName: text("display_name").notNull(),
  phoneE164: text("phone_e164"),
  email: text("email"),
  language: text("language").notNull().default("ar"),
  ownerMemberId: text("owner_member_id"),
  /** ADR-115: the company a contact works for. */
  companyId: text("company_id"),
  consent: jsonb("consent").notNull().default(emptyObject),
  customFields: jsonb("custom_fields").notNull().default(emptyObject),
  status: text("status").notNull().default("active"),
  searchText: text("search_text").notNull().default(""),
  createdAt: at("created_at").notNull().defaultNow(),
  updatedAt: at("updated_at").notNull().defaultNow(),
});

export const inboxChannels = pgTable("inbox_channels", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id").notNull(),
  kind: text("kind").notNull(),
  name: text("name").notNull(),
  status: text("status").notNull().default("active"),
  health: text("health").notNull().default("unknown"),
  healthDetail: text("health_detail"),
  botId: text("bot_id"),
  bridgeConnectionId: text("bridge_connection_id"),
  settings: jsonb("settings").notNull().default(emptyObject),
  secretsCiphertext: bytea("secrets_ciphertext"),
  secretsKeyVersion: integer("secrets_key_version"),
  lastReceivedAt: at("last_received_at"),
  createdAt: at("created_at").notNull().defaultNow(),
  updatedAt: at("updated_at").notNull().defaultNow(),
});

export const channelIdentities = pgTable("channel_identities", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id").notNull(),
  channelId: text("channel_id").notNull(),
  externalId: text("external_id").notNull(),
  bsuid: text("bsuid"),
  phoneE164: text("phone_e164"),
  username: text("username"),
  email: text("email"),
  displayName: text("display_name"),
  contactId: text("contact_id"),
  searchText: text("search_text").notNull().default(""),
  createdAt: at("created_at").notNull().defaultNow(),
  updatedAt: at("updated_at").notNull().defaultNow(),
});

export const inboxThreads = pgTable("inbox_threads", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id").notNull(),
  channelId: text("channel_id").notNull(),
  identityId: text("identity_id").notNull(),
  nextSeq: seq("next_seq").notNull().default(1),
  lastMessageAt: at("last_message_at"),
  lastInboundAt: at("last_inbound_at"),
  lastDirection: text("last_direction"),
  preview: text("preview"),
  agentConversationId: text("agent_conversation_id"),
  agentOutSeq: seq("agent_out_seq").notNull().default(0),
  createdAt: at("created_at").notNull().defaultNow(),
  updatedAt: at("updated_at").notNull().defaultNow(),
});

export const threadCycles = pgTable("thread_cycles", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id").notNull(),
  threadId: text("thread_id").notNull(),
  status: text("status").notNull().default("open"),
  handler: text("handler").notNull().default("unassigned"),
  ownerMemberId: text("owner_member_id"),
  aiPaused: boolean("ai_paused").notNull().default(false),
  openedAt: at("opened_at").notNull().defaultNow(),
  firstResponseAt: at("first_response_at"),
  firstHumanReplyAt: at("first_human_reply_at"),
  snoozedUntil: at("snoozed_until"),
  snoozeUntilReply: boolean("snooze_until_reply").notNull().default(false),
  resolvedAt: at("resolved_at"),
  resolvedByMemberId: text("resolved_by_member_id"),
  resolvedBySystem: boolean("resolved_by_system").notNull().default(false),
  closingCategory: text("closing_category"),
  closingSummary: text("closing_summary"),
  updatedAt: at("updated_at").notNull().defaultNow(),
});

export const inboxMessages = pgTable("inbox_messages", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id").notNull(),
  threadId: text("thread_id").notNull(),
  channelId: text("channel_id").notNull(),
  cycleId: text("cycle_id"),
  seq: seq("seq").notNull(),
  direction: text("direction").notNull(),
  authorType: text("author_type").notNull(),
  authorMemberId: text("author_member_id"),
  kind: text("kind").notNull(),
  body: text("body"),
  replyToId: text("reply_to_id"),
  providerMessageId: text("provider_message_id"),
  payload: jsonb("payload").notNull().default(emptyObject),
  /** `body` normalised for search by the database itself (migration 0050); never written here. */
  searchText: text("search_text").generatedAlwaysAs(sql`app_internal.search_text(body)`),
  /** Not given to the agent yet: a file in it, or in an earlier message, is still being read (ADR-133 §3). */
  agentHoldUntil: at("agent_hold_until"),
  createdAt: at("created_at").notNull().defaultNow(),
});

export const outboundMessages = pgTable("outbound_messages", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id").notNull(),
  messageId: text("message_id").notNull(),
  threadId: text("thread_id").notNull(),
  channelId: text("channel_id").notNull(),
  source: text("source").notNull(),
  clientKey: text("client_key").notNull(),
  state: text("state").notNull().default("queued"),
  errorCode: text("error_code"),
  errorDetail: text("error_detail"),
  providerMessageId: text("provider_message_id"),
  attempts: integer("attempts").notNull().default(0),
  nextAttemptAt: at("next_attempt_at").notNull().defaultNow(),
  leaseOwner: text("lease_owner"),
  leaseUntil: at("lease_until"),
  leaseEpoch: seq("lease_epoch").notNull().default(0),
  createdAt: at("created_at").notNull().defaultNow(),
  updatedAt: at("updated_at").notNull().defaultNow(),
});

export const inboxAttachments = pgTable("inbox_attachments", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id").notNull(),
  /** Null while an upload waits for the reply that will carry it; `threadId` is set then (ADR-133). */
  messageId: text("message_id"),
  threadId: text("thread_id"),
  uploadedBy: text("uploaded_by"),
  fileId: text("file_id"),
  fileName: text("file_name"),
  mimeType: text("mime_type").notNull(),
  sizeBytes: seq("size_bytes"),
  providerMediaId: text("provider_media_id"),
  providerUrl: text("provider_url"),
  status: text("status").notNull().default("pending"),
  errorCode: text("error_code"),
  understanding: text("understanding"),
  attempts: integer("attempts").notNull().default(0),
  nextAttemptAt: at("next_attempt_at").notNull().defaultNow(),
  leaseUntil: at("lease_until"),
  processedAt: at("processed_at"),
  createdAt: at("created_at").notNull().defaultNow(),
});

export const internalNotes = pgTable("internal_notes", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id").notNull(),
  threadId: text("thread_id").notNull(),
  authorMemberId: text("author_member_id").notNull(),
  body: text("body").notNull(),
  mentions: text("mentions").array().notNull().default(sql`'{}'`),
  createdAt: at("created_at").notNull().defaultNow(),
});

export const ownershipChanges = pgTable("ownership_changes", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id").notNull(),
  cycleId: text("cycle_id").notNull(),
  fromMemberId: text("from_member_id"),
  toMemberId: text("to_member_id"),
  fromHandler: text("from_handler").notNull(),
  toHandler: text("to_handler").notNull(),
  reason: text("reason").notNull(),
  actorMemberId: text("actor_member_id"),
  createdAt: at("created_at").notNull().defaultNow(),
});

export const threadReadStates = pgTable("thread_read_states", {
  threadId: text("thread_id").notNull(),
  memberId: text("member_id").notNull(),
  workspaceId: text("workspace_id").notNull(),
  lastReadSeq: seq("last_read_seq").notNull().default(0),
  updatedAt: at("updated_at").notNull().defaultNow(),
});

export const channelReceipts = pgTable("channel_receipts", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id").notNull(),
  channelId: text("channel_id").notNull(),
  payloadHash: text("payload_hash").notNull(),
  body: text("body").notNull(),
  status: text("status").notNull().default("pending"),
  attempts: integer("attempts").notNull().default(0),
  errorCode: text("error_code"),
  leaseUntil: at("lease_until"),
  receivedAt: at("received_at").notNull().defaultNow(),
  processedAt: at("processed_at"),
});

/** A WhatsApp template synced from the channel's business account (ADR-133 §4). */
export const messageTemplates = pgTable("message_templates", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id").notNull(),
  channelId: text("channel_id").notNull(),
  providerId: text("provider_id").notNull(),
  name: text("name").notNull(),
  language: text("language").notNull(),
  category: text("category").notNull(),
  status: text("status").notNull(),
  header: text("header"),
  body: text("body").notNull().default(""),
  footer: text("footer"),
  buttons: jsonb("buttons").notNull().default(sql`'[]'::jsonb`),
  variables: jsonb("variables").notNull().default(sql`'[]'::jsonb`),
  named: boolean("named").notNull().default(false),
  unsupported: text("unsupported"),
  syncedAt: at("synced_at").notNull().defaultNow(),
});

/** ADR-139 (migration 0053). */
export const tickets = pgTable("tickets", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id").notNull(),
  revision: integer("revision").notNull().default(0),
  number: integer("number").notNull(),
  subject: text("subject").notNull(),
  summary: text("summary"),
  status: text("status").notNull().default("open"),
  priority: text("priority").notNull().default("normal"),
  origin: text("origin").notNull(),
  assigneeMemberId: text("assignee_member_id"),
  threadId: text("thread_id"),
  contactId: text("contact_id"),
  botId: text("bot_id"),
  solution: text("solution"),
  createdBy: text("created_by"),
  createdAt: at("created_at").notNull().defaultNow(),
  updatedAt: at("updated_at").notNull().defaultNow(),
  solvedAt: at("solved_at"),
  solvedBy: text("solved_by"),
});

export const ticketEvents = pgTable("ticket_events", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id").notNull(),
  ticketId: text("ticket_id").notNull(),
  seq: bigint("seq", { mode: "number" }).generatedAlwaysAsIdentity(),
  kind: text("kind").notNull(),
  actorMemberId: text("actor_member_id"),
  toMemberId: text("to_member_id"),
  detail: text("detail"),
  at: at("at").notNull().defaultNow(),
});
