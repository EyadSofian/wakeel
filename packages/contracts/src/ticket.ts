import { z } from "zod";
import { BotId, ContactId, IsoDateTime, MembershipId, ThreadId, TicketEventId, TicketId } from "./common";
import { ChannelKind, TicketStatus } from "./inbox";

/**
 * Tickets (ADR-139): one customer problem a person has to look into. The agent's handoff opens one;
 * it then moves with its conversation until someone solves it.
 */

export const TicketPriority = z.enum(["low", "normal", "high", "urgent"]);
export type TicketPriority = z.infer<typeof TicketPriority>;

export const TicketOrigin = z.enum(["agent", "member"]);

export const Ticket = z.object({
  id: TicketId,
  revision: z.number().int().nonnegative(),
  /** Counted from 1 in each workspace. */
  number: z.number().int().positive(),
  subject: z.string(),
  summary: z.string().nullable(),
  status: TicketStatus,
  priority: TicketPriority,
  origin: TicketOrigin,
  assigneeMembershipId: MembershipId.nullable(),
  threadId: ThreadId.nullable(),
  contactId: ContactId.nullable(),
  botId: BotId.nullable(),
  /** The contact's name, or the one the channel gave; null without a customer. */
  customerName: z.string().nullable(),
  channelKind: ChannelKind.nullable(),
  solution: z.string().nullable(),
  createdAt: IsoDateTime,
  updatedAt: IsoDateTime,
  solvedAt: IsoDateTime.nullable(),
});
export type Ticket = z.infer<typeof Ticket>;

export const TicketEventKind = z.enum([
  "opened",
  "handed_over",
  "assigned",
  "waiting",
  "open",
  "priority",
  "solved",
  "reopened",
]);
export type TicketEventKind = z.infer<typeof TicketEventKind>;

export const TicketEvent = z.object({
  id: TicketEventId,
  kind: TicketEventKind,
  actorMembershipId: MembershipId.nullable(),
  toMembershipId: MembershipId.nullable(),
  detail: z.string().nullable(),
  at: IsoDateTime,
});
export type TicketEvent = z.infer<typeof TicketEvent>;

export const TicketDetail = Ticket.extend({ events: z.array(TicketEvent) });
export type TicketDetail = z.infer<typeof TicketDetail>;

export const TicketView = z.enum(["unsolved", "mine", "unassigned", "waiting", "solved"]);
export type TicketView = z.infer<typeof TicketView>;

export const TicketListQuery = z.object({
  view: TicketView.default("unsolved"),
  contactId: ContactId.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  cursor: z.string().min(1).max(256).optional(),
});
export type TicketListQuery = z.infer<typeof TicketListQuery>;

export const TicketPage = z.object({ data: z.array(Ticket), nextCursor: z.string().nullable() });
export type TicketPage = z.infer<typeof TicketPage>;

export const TicketCounts = z.object({
  unsolved: z.number().int(),
  mine: z.number().int(),
  unassigned: z.number().int(),
  waiting: z.number().int(),
});
export type TicketCounts = z.infer<typeof TicketCounts>;

const subject = z.string().trim().min(1).max(200);

export const CreateTicketRequest = z.strictObject({
  subject,
  summary: z.string().trim().max(2000).optional(),
  priority: TicketPriority.default("normal"),
  threadId: ThreadId.optional(),
  contactId: ContactId.optional(),
});
export type CreateTicketRequest = z.input<typeof CreateTicketRequest>;

export const UpdateTicketRequest = z.strictObject({
  subject: subject.optional(),
  priority: TicketPriority.optional(),
  /** Solving has its own call, because it also ends the conversation. */
  status: z.enum(["open", "waiting"]).optional(),
});
export type UpdateTicketRequest = z.infer<typeof UpdateTicketRequest>;

export const AssignTicketRequest = z.strictObject({ membershipId: MembershipId.nullable() });
export const SolveTicketRequest = z.strictObject({ solution: z.string().trim().max(1000).optional() });
export type SolveTicketRequest = z.infer<typeof SolveTicketRequest>;
