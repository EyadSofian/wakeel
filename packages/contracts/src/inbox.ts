import { z } from "zod";
import {
  BotId,
  ChannelId,
  ChannelIdentityId,
  ChannelTemplateId,
  ConnectionId,
  ContactId,
  ConversationId,
  CycleId,
  InboxAttachmentId,
  InboxMessageId,
  InternalNoteId,
  IsoDateTime,
  MembershipId,
  OutboundMessageId,
  ThreadId,
  TicketId,
} from "./common";

/**
 * The native inbox (ADR-112 to 114). Contacts are workspace-level; a thread is one identity on one
 * channel and never splits; a cycle is the unit of work inside it. Business rules ported from
 * Avenor CRM as concepts: statuses, handler, delivery states, consent.
 */

export const CHANNEL_KINDS = [
  "web_chat",
  "simulator",
  "whatsapp",
  "messenger",
  "instagram",
  "telegram",
  "email",
  "custom",
] as const;
export const ChannelKind = z.enum(CHANNEL_KINDS);
export type ChannelKind = z.infer<typeof ChannelKind>;

export const ChannelStatus = z.enum(["active", "paused", "disconnected"]);
export type ChannelStatus = z.infer<typeof ChannelStatus>;

export const ChannelHealth = z.enum(["unknown", "healthy", "warning", "error"]);
export type ChannelHealth = z.infer<typeof ChannelHealth>;

/** `open` needs a person or the agent; `pending` waits for the customer (clocks pause). */
export const CycleStatus = z.enum(["open", "pending", "snoozed", "resolved"]);
export type CycleStatus = z.infer<typeof CycleStatus>;

/** Who is answering. Separate from status so filters stay simple (ADR-113 §3). */
export const Handler = z.enum(["unassigned", "member", "ai"]);
export type Handler = z.infer<typeof Handler>;

export const MessageDirection = z.enum(["inbound", "outbound"]);
export type MessageDirection = z.infer<typeof MessageDirection>;

export const InboxAuthorType = z.enum(["customer", "member", "agent", "automation", "business_app", "system"]);
export type InboxAuthorType = z.infer<typeof InboxAuthorType>;

export const InboxMessageKind = z.enum([
  "text",
  "image",
  "video",
  "audio",
  "file",
  "location",
  "reaction",
  "interactive",
  "template",
  "system",
]);
export type InboxMessageKind = z.infer<typeof InboxMessageKind>;

/** `unknown` means the provider may have delivered it: never retried without a person's confirmation. */
export const DeliveryState = z.enum([
  "queued",
  "sending",
  "sent",
  "delivered",
  "read",
  "failed",
  "unknown",
  "cancelled",
]);
export type DeliveryState = z.infer<typeof DeliveryState>;

export const ConsentState = z.enum(["granted", "unknown", "opted_out"]);
export type ConsentState = z.infer<typeof ConsentState>;

export const ClosingCategory = z.enum(["resolved", "won", "booked", "not_interested", "support", "spam", "other"]);
export type ClosingCategory = z.infer<typeof ClosingCategory>;

/** Where the next outbound text may go: a free reply, only a template, or nothing (ADR-114 §5). */
export const WindowState = z.enum(["none", "open", "tag", "closed"]);
export type WindowState = z.infer<typeof WindowState>;

const text = (max: number) => z.string().trim().min(1).max(max);

// Contacts -------------------------------------------------------------------------------------

export const ContactConsent = z.record(ChannelKind, ConsentState);
export type ContactConsent = z.infer<typeof ContactConsent>;

export const Contact = z.object({
  id: ContactId,
  displayName: text(200),
  phoneE164: z
    .string()
    .regex(/^\+[1-9][0-9]{6,14}$/)
    .nullable(),
  email: z.email().max(254).nullable(),
  language: z.enum(["ar", "en"]),
  ownerMembershipId: MembershipId.nullable(),
  consent: ContactConsent,
  customFields: z.record(z.string(), z.json()),
  status: z.enum(["active", "archived"]),
  createdAt: IsoDateTime,
  updatedAt: IsoDateTime,
});
export type Contact = z.infer<typeof Contact>;

export const CreateContactRequest = z.strictObject({
  displayName: text(200),
  phone: z.string().trim().max(32).optional(),
  email: z.email().max(254).optional(),
  language: z.enum(["ar", "en"]).default("ar"),
  ownerMembershipId: MembershipId.optional(),
  customFields: z.record(z.string(), z.json()).default({}),
});
export type CreateContactRequest = z.infer<typeof CreateContactRequest>;

export const UpdateContactRequest = z.strictObject({
  displayName: text(200).optional(),
  phone: z.string().trim().max(32).nullable().optional(),
  email: z.email().max(254).nullable().optional(),
  language: z.enum(["ar", "en"]).optional(),
  ownerMembershipId: MembershipId.nullable().optional(),
  customFields: z.record(z.string(), z.json()).optional(),
  status: z.enum(["active", "archived"]).optional(),
});
export type UpdateContactRequest = z.infer<typeof UpdateContactRequest>;

export const ContactListQuery = z.object({
  search: z.string().trim().min(1).max(200).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(30),
  cursor: z.string().min(1).max(256).optional(),
});
export type ContactListQuery = z.infer<typeof ContactListQuery>;

export const ContactPage = z.object({ data: z.array(Contact), nextCursor: z.string().nullable() });
export type ContactPage = z.infer<typeof ContactPage>;

// Channels -------------------------------------------------------------------------------------

/** A channel as the Studio sees it: never a secret, only whether one is set. */
export const Channel = z.object({
  id: ChannelId,
  kind: ChannelKind,
  name: text(100),
  status: ChannelStatus,
  health: ChannelHealth,
  healthDetail: z.string().nullable(),
  botId: BotId.nullable(),
  bridgeConnectionId: ConnectionId.nullable(),
  /** Provider-specific public settings (page id, phone number id, allowed origins). No secrets. */
  settings: z.record(z.string(), z.json()),
  hasSecrets: z.boolean(),
  /** The address a provider posts to, or the script a site embeds. Built by the API from the id. */
  webhookUrl: z.string().nullable(),
  lastReceivedAt: IsoDateTime.nullable(),
  createdAt: IsoDateTime,
});
export type Channel = z.infer<typeof Channel>;

export const CreateChannelRequest = z.strictObject({
  kind: ChannelKind,
  name: text(100),
  botId: BotId.optional(),
  settings: z.record(z.string(), z.json()).default({}),
  /** Write-only provider secrets (access token, app secret, verify token, signing key). */
  secrets: z.record(z.string(), z.string().min(1).max(4096)).default({}),
});
export type CreateChannelRequest = z.infer<typeof CreateChannelRequest>;

/**
 * What an admin needs to finish connecting a channel: the address to paste into the provider and the
 * secrets the platform made for them. Everything the provider issued (access token, app secret) is
 * never returned.
 */
export const ChannelSetup = z.object({
  webhookUrl: z.string().nullable(),
  verifyToken: z.string().nullable(),
  signingKey: z.string().nullable(),
});
export type ChannelSetup = z.infer<typeof ChannelSetup>;

export const ChannelCreated = z.object({ channel: Channel, setup: ChannelSetup });
export type ChannelCreated = z.infer<typeof ChannelCreated>;

export const UpdateChannelRequest = z.strictObject({
  name: text(100).optional(),
  status: ChannelStatus.optional(),
  botId: BotId.nullable().optional(),
  settings: z.record(z.string(), z.json()).optional(),
  secrets: z.record(z.string(), z.string().min(1).max(4096)).optional(),
});
export type UpdateChannelRequest = z.infer<typeof UpdateChannelRequest>;

// Threads, cycles, messages ---------------------------------------------------------------------

export const InboxAttachment = z.object({
  id: InboxAttachmentId,
  fileName: z.string().nullable(),
  mimeType: z.string(),
  sizeBytes: z.number().int().nonnegative().nullable(),
  status: z.enum(["pending", "stored", "failed", "too_large"]),
  /** What a reader saw in the picture or heard in the voice note, as the agent was told (ADR-133 §3). */
  understanding: z.string().nullable(),
});
export type InboxAttachment = z.infer<typeof InboxAttachment>;

/** Announces a file a member wants to send; the bytes go straight to the object store (ADR-133 §2). */
export const CreateInboxAttachmentRequest = z.strictObject({
  fileName: text(255),
  mimeType: z.string().trim().min(3).max(127),
  sizeBytes: z.number().int().positive(),
});
export type CreateInboxAttachmentRequest = z.infer<typeof CreateInboxAttachmentRequest>;

export const CreateInboxAttachmentResponse = z.object({
  attachment: InboxAttachment,
  upload: z.object({
    url: z.string(),
    method: z.literal("PUT"),
    headers: z.record(z.string(), z.string()),
    expiresAt: IsoDateTime,
  }),
});
export type CreateInboxAttachmentResponse = z.infer<typeof CreateInboxAttachmentResponse>;

// WhatsApp templates (ADR-133 §4) ---------------------------------------------------------------

export const TemplateVariable = z.object({
  /** `1`, `2`… or a name, as written between the braces. */
  key: z.string().min(1).max(100),
  example: z.string().max(1024).nullable(),
});
export type TemplateVariable = z.infer<typeof TemplateVariable>;

export const TemplateUnsupported = z.enum(["header_media", "header_variable", "button_variable", "component"]);
export type TemplateUnsupported = z.infer<typeof TemplateUnsupported>;

export const ChannelTemplate = z.object({
  id: ChannelTemplateId,
  channelId: ChannelId,
  name: z.string(),
  language: z.string(),
  category: z.enum(["marketing", "utility", "authentication", "other"]),
  /** The provider's word in lower case. Only `approved` can be sent. */
  status: z.string(),
  header: z.string().nullable(),
  body: z.string(),
  footer: z.string().nullable(),
  buttons: z.array(z.string()),
  variables: z.array(TemplateVariable),
  /** Why Wakeelk cannot send it; null when it can. */
  unsupported: TemplateUnsupported.nullable(),
  syncedAt: IsoDateTime,
});
export type ChannelTemplate = z.infer<typeof ChannelTemplate>;

export const ChannelTemplateList = z.object({ data: z.array(ChannelTemplate), nextCursor: z.null() });
export type ChannelTemplateList = z.infer<typeof ChannelTemplateList>;

export const SendTemplateRequest = z.strictObject({
  clientKey: z.string().min(8).max(90),
  templateId: ChannelTemplateId,
  /** One value per variable, by key. */
  values: z.record(z.string(), text(1024)).default({}),
});
export type SendTemplateRequest = z.infer<typeof SendTemplateRequest>;

export const InboxMessage = z.object({
  id: InboxMessageId,
  threadId: ThreadId,
  cycleId: CycleId.nullable(),
  seq: z.number().int().positive(),
  direction: MessageDirection,
  authorType: InboxAuthorType,
  authorMembershipId: MembershipId.nullable(),
  kind: InboxMessageKind,
  body: z.string().nullable(),
  replyToId: InboxMessageId.nullable(),
  attachments: z.array(InboxAttachment),
  delivery: z
    .object({
      id: OutboundMessageId,
      state: DeliveryState,
      errorCode: z.string().nullable(),
      errorDetail: z.string().nullable(),
    })
    .nullable(),
  createdAt: IsoDateTime,
});
export type InboxMessage = z.infer<typeof InboxMessage>;

export const InternalNote = z.object({
  id: InternalNoteId,
  threadId: ThreadId,
  authorMembershipId: MembershipId,
  body: z.string(),
  mentions: z.array(MembershipId),
  createdAt: IsoDateTime,
});
export type InternalNote = z.infer<typeof InternalNote>;

export const ThreadSummary = z.object({
  id: ThreadId,
  channelId: ChannelId,
  channelKind: ChannelKind,
  channelName: z.string(),
  identityId: ChannelIdentityId,
  contactId: ContactId.nullable(),
  displayName: z.string(),
  cycleId: CycleId.nullable(),
  status: CycleStatus,
  handler: Handler,
  ownerMembershipId: MembershipId.nullable(),
  aiPaused: z.boolean(),
  unread: z.number().int().nonnegative(),
  preview: z.string().nullable(),
  lastDirection: MessageDirection.nullable(),
  lastMessageAt: IsoDateTime.nullable(),
  windowState: WindowState,
  windowClosesAt: IsoDateTime.nullable(),
  snoozedUntil: IsoDateTime.nullable(),
  hasFailedSend: z.boolean(),
});
export type ThreadSummary = z.infer<typeof ThreadSummary>;

/** The built-in views of ADR-113 §6 and the Avenor inbox left pane. */
export const InboxView = z.enum([
  "mine",
  "unassigned",
  "all",
  "ai",
  "snoozed",
  "pending",
  "resolved",
  "failed_sends",
  "window_closing",
]);
export type InboxView = z.infer<typeof InboxView>;

export const ThreadListQuery = z.object({
  view: InboxView.default("mine"),
  channelId: ChannelId.optional(),
  channelKind: ChannelKind.optional(),
  ownerMembershipId: MembershipId.optional(),
  contactId: ContactId.optional(),
  search: z.string().trim().min(1).max(200).optional(),
  sort: z.enum(["newest", "waiting_longest"]).default("newest"),
  limit: z.coerce.number().int().min(1).max(100).default(30),
  cursor: z.string().min(1).max(256).optional(),
});
export type ThreadListQuery = z.infer<typeof ThreadListQuery>;

export const ThreadPage = z.object({ data: z.array(ThreadSummary), nextCursor: z.string().nullable() });
export type ThreadPage = z.infer<typeof ThreadPage>;

export const CycleSummary = z.object({
  id: CycleId,
  status: CycleStatus,
  handler: Handler,
  ownerMembershipId: MembershipId.nullable(),
  openedAt: IsoDateTime,
  firstResponseAt: IsoDateTime.nullable(),
  firstHumanReplyAt: IsoDateTime.nullable(),
  resolvedAt: IsoDateTime.nullable(),
  closingCategory: ClosingCategory.nullable(),
  closingSummary: z.string().nullable(),
});
export type CycleSummary = z.infer<typeof CycleSummary>;

/** A ticket's state (ADR-139). `waiting` waits for the customer; their next message opens it again. */
export const TicketStatus = z.enum(["open", "waiting", "solved"]);
export type TicketStatus = z.infer<typeof TicketStatus>;

export const ThreadTicket = z.object({ id: TicketId, number: z.number().int().positive(), status: TicketStatus });
export type ThreadTicket = z.infer<typeof ThreadTicket>;

export const ThreadDetail = z.object({
  thread: ThreadSummary,
  contact: Contact.nullable(),
  cycles: z.array(CycleSummary),
  messages: z.array(InboxMessage),
  notes: z.array(InternalNote),
  /** The agent that answered here and its own copy of the conversation (ADR-135 §5). */
  agent: z.object({ botId: BotId, conversationId: ConversationId }).nullable(),
  /** The ticket about it that is not solved yet (ADR-139). */
  ticket: ThreadTicket.nullable(),
  nextBeforeSeq: z.number().int().positive().nullable(),
  /** Whether a message arrived since the member opened it: the send-time check (ADR-113 §4). */
  lastSeq: z.number().int().nonnegative(),
});
export type ThreadDetail = z.infer<typeof ThreadDetail>;

export const ThreadMessagesQuery = z.object({
  beforeSeq: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

/** A reply typed by a member. `clientKey` makes a double click or retry idempotent. */
export const SendReplyRequest = z
  .strictObject({
    clientKey: z.string().min(8).max(90),
    /** May be empty when the reply carries files. */
    body: z.string().trim().max(4096),
    replyToId: InboxMessageId.optional(),
    /** Files uploaded for this thread. Each one leaves as its own message (ADR-133 §2). */
    attachmentIds: z.array(InboxAttachmentId).max(10).default([]),
    /** The last `seq` the member saw. A newer inbound message makes the API answer with a warning, never a block. */
    seenSeq: z.number().int().nonnegative().optional(),
    /** Set after the warning, to send anyway. */
    confirmedNewActivity: z.boolean().default(false),
  })
  .refine((r) => r.body !== "" || r.attachmentIds.length > 0, {
    path: ["body"],
    message: "Write a message or attach a file",
  });
export type SendReplyRequest = z.infer<typeof SendReplyRequest>;

/** A reply accepted and queued. A repeat with the same `clientKey` answers with `replayed: true`. */
export const SendReplyResponse = z.object({
  messageId: InboxMessageId,
  outboundId: OutboundMessageId,
  /** Every send of the reply: one, plus one per further file. */
  outboundIds: z.array(OutboundMessageId),
  seq: z.number().int().positive(),
  replayed: z.boolean(),
});
export type SendReplyResponse = z.infer<typeof SendReplyResponse>;

export const AddNoteRequest = z.strictObject({
  body: text(4096),
  mentions: z.array(MembershipId).max(20).default([]),
});
export type AddNoteRequest = z.infer<typeof AddNoteRequest>;

export const AssignRequest = z.strictObject({ membershipId: MembershipId.nullable() });
export type AssignRequest = z.infer<typeof AssignRequest>;

export const SnoozeRequest = z.strictObject({
  until: IsoDateTime.optional(),
  untilReply: z.boolean().default(false),
});
export type SnoozeRequest = z.infer<typeof SnoozeRequest>;

export const ResolveRequest = z.strictObject({
  category: ClosingCategory,
  summary: z.string().trim().max(1000).optional(),
});
export type ResolveRequest = z.infer<typeof ResolveRequest>;

export const RetryRequest = z.strictObject({
  /** Required when the message is `unknown`: the member confirms it may not have been delivered. */
  confirmUnknown: z.boolean().default(false),
});
export type RetryRequest = z.infer<typeof RetryRequest>;

export const LinkContactRequest = z.strictObject({ contactId: ContactId });
export type LinkContactRequest = z.infer<typeof LinkContactRequest>;

export const InboxCounts = z.object({
  mine: z.number().int(),
  unassigned: z.number().int(),
  all: z.number().int(),
  ai: z.number().int(),
  snoozed: z.number().int(),
  pending: z.number().int(),
  failedSends: z.number().int(),
});
export type InboxCounts = z.infer<typeof InboxCounts>;

/** Realtime events carry ids and sequence numbers only; the Studio refetches (ADR-114 §6). */
export const InboxEvent = z.object({
  type: z.enum([
    "message.created",
    "message.delivery",
    "thread.updated",
    "cycle.opened",
    "cycle.resolved",
    "note.created",
    "presence",
  ]),
  threadId: ThreadId,
  seq: z.number().int().nonnegative().optional(),
  membershipId: MembershipId.optional(),
});
export type InboxEvent = z.infer<typeof InboxEvent>;

/** A staff member typing as a customer on a simulator channel. */
export const SimulatorMessageRequest = z.strictObject({
  channelId: ChannelId,
  /** The simulated customer; the same id continues the same thread. */
  customer: z.string().trim().min(1).max(100).default("customer-1"),
  name: z.string().trim().max(200).optional(),
  text: text(4096),
});
export type SimulatorMessageRequest = z.infer<typeof SimulatorMessageRequest>;

export const ChannelHealthCheck = z.object({
  health: ChannelHealth,
  detail: z.string().nullable(),
});
export type ChannelHealthCheck = z.infer<typeof ChannelHealthCheck>;
