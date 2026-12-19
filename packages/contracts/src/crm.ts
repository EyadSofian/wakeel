import { z } from "zod";
import {
  CompanyId,
  ContactId,
  CustomFieldId,
  DealId,
  DealNoteId,
  InboxMessageId,
  IsoDateTime,
  LabelId,
  LostReasonId,
  MembershipId,
  PipelineId,
  StageId,
  TaskId,
  ThreadId,
} from "./common";

/**
 * The CRM and tasks (ADR-115), ported from Avenor's Crm module as rules: pipelines with stage
 * requirements, deals with a next step, a structured lost reason and an append-only stage history,
 * companies, labels, custom fields, and tasks with reminders. Amounts are integer minor units.
 */

export const CURRENCIES = ["AED", "SAR", "QAR", "KWD", "BHD", "OMR", "EGP", "USD", "EUR", "GBP"] as const;
export const Currency = z.enum(CURRENCIES);
export type Currency = z.infer<typeof Currency>;

/** Digits after the decimal point: the Gulf dinars and rial have three. */
export const MINOR_DIGITS: Record<Currency, number> = {
  AED: 2,
  SAR: 2,
  QAR: 2,
  KWD: 3,
  BHD: 3,
  OMR: 3,
  EGP: 2,
  USD: 2,
  EUR: 2,
  GBP: 2,
};

/** One shared cap for every path that writes a value: 10 billion in major units (ADR-115 §2). */
export const MAX_VALUE_MINOR = 10_000_000_000_00;
export const MAX_OPEN_STAGES = 20;
export const MAX_LINE_ITEMS = 50;

export const Money = z.object({
  amountMinor: z.number().int().min(0).max(MAX_VALUE_MINOR),
  currency: Currency,
});
export type Money = z.infer<typeof Money>;

const text = (max: number) => z.string().trim().min(1).max(max);
const maybe = (max: number) => z.string().trim().max(max).nullable();

/** `value`, `expected_close`, `next_step`, or `field:<custom field key>` (a deal custom field that must be filled). */
export const StageRequirement = z.string().regex(/^(value|expected_close|next_step|field:[a-z][a-z0-9_]{0,39})$/);
export const STAGE_REQUIREMENTS = ["value", "expected_close", "next_step"] as const;

// Companies, labels, custom fields -------------------------------------------------------------

export const Company = z.object({
  id: CompanyId,
  name: text(200),
  domain: maybe(200),
  industry: maybe(100),
  city: maybe(100),
  countryCode: z
    .string()
    .regex(/^[A-Z]{2}$/)
    .nullable(),
  contactCount: z.number().int().nonnegative(),
  createdAt: IsoDateTime,
});
export type Company = z.infer<typeof Company>;

export const CreateCompanyRequest = z.strictObject({
  name: text(200),
  domain: z.string().trim().max(200).optional(),
  industry: z.string().trim().max(100).optional(),
  city: z.string().trim().max(100).optional(),
  countryCode: z
    .string()
    .regex(/^[A-Z]{2}$/)
    .optional(),
});
export type CreateCompanyRequest = z.infer<typeof CreateCompanyRequest>;

export const UpdateCompanyRequest = CreateCompanyRequest.partial();
export type UpdateCompanyRequest = z.infer<typeof UpdateCompanyRequest>;

export const LABEL_COLOURS = ["neutral", "accent", "success", "warning", "error", "info"] as const;
export const LabelColour = z.enum(LABEL_COLOURS);

export const Label = z.object({
  id: LabelId,
  name: text(50),
  colour: LabelColour,
  appliesTo: z.enum(["contact", "deal", "both"]),
  revision: z.number().int().nonnegative(),
  contactCount: z.number().int().nonnegative().nullable(),
  dealCount: z.number().int().nonnegative().nullable(),
});
export type Label = z.infer<typeof Label>;

export const CreateLabelRequest = z.strictObject({
  name: text(50),
  colour: LabelColour.default("neutral"),
  appliesTo: z.enum(["contact", "deal", "both"]).default("both"),
});
export type CreateLabelRequest = z.infer<typeof CreateLabelRequest>;
export const UpdateLabelRequest = CreateLabelRequest;
export type UpdateLabelRequest = z.infer<typeof UpdateLabelRequest>;

export const CustomFieldType = z.enum(["text", "number", "date", "select", "boolean"]);
export const CustomFieldEntity = z.enum(["contact", "deal", "company"]);

export const CustomFieldDef = z.object({
  id: CustomFieldId,
  entity: CustomFieldEntity,
  key: z.string().regex(/^[a-z][a-z0-9_]{0,39}$/),
  label: text(80),
  labelAr: maybe(80),
  type: CustomFieldType,
  options: z.array(z.string().trim().min(1).max(80)).max(50),
  required: z.boolean(),
  archived: z.boolean(),
});
export type CustomFieldDef = z.infer<typeof CustomFieldDef>;

export const CreateCustomFieldRequest = z.strictObject({
  entity: CustomFieldEntity,
  key: z.string().regex(/^[a-z][a-z0-9_]{0,39}$/),
  label: text(80),
  labelAr: z.string().trim().max(80).optional(),
  type: CustomFieldType,
  options: z.array(z.string().trim().min(1).max(80)).max(50).default([]),
  required: z.boolean().default(false),
});
export type CreateCustomFieldRequest = z.infer<typeof CreateCustomFieldRequest>;

// Pipelines --------------------------------------------------------------------------------------

export const StageKind = z.enum(["open", "won", "lost"]);

export const Stage = z.object({
  id: StageId,
  name: text(60),
  nameAr: maybe(60),
  kind: StageKind,
  position: z.number().int().nonnegative(),
  probability: z.number().int().min(0).max(100).nullable(),
  requirements: z.array(StageRequirement),
  archived: z.boolean(),
});
export type Stage = z.infer<typeof Stage>;

export const Pipeline = z.object({
  id: PipelineId,
  name: text(100),
  isDefault: z.boolean(),
  archived: z.boolean(),
  revision: z.number().int().nonnegative(),
  stages: z.array(Stage),
});
export type Pipeline = z.infer<typeof Pipeline>;

export const StageInput = z.strictObject({
  /** Present: edits that stage. Absent: adds one. An active stage left out is archived. */
  id: StageId.optional(),
  name: text(60),
  nameAr: z.string().trim().max(60).optional(),
  probability: z.number().int().min(0).max(100).optional(),
  requirements: z.array(StageRequirement).max(10).default([]),
});
export type StageInput = z.infer<typeof StageInput>;

export const CreatePipelineRequest = z.strictObject({
  name: text(100),
  stages: z
    .array(StageInput.omit({ id: true }))
    .min(1)
    .max(MAX_OPEN_STAGES),
});
export type CreatePipelineRequest = z.infer<typeof CreatePipelineRequest>;

export const UpdatePipelineRequest = z.strictObject({
  name: text(100),
  stages: z.array(StageInput).min(1).max(MAX_OPEN_STAGES),
  /** For each removed stage that still holds open deals: where they go. */
  retire: z
    .array(z.strictObject({ stageId: StageId, moveOpenDealsTo: StageId }))
    .max(MAX_OPEN_STAGES)
    .default([]),
});
export type UpdatePipelineRequest = z.infer<typeof UpdatePipelineRequest>;

export const PipelineUsage = z.object({
  pipelineId: PipelineId,
  openDealsByStage: z.record(z.string(), z.number().int()),
});
export type PipelineUsage = z.infer<typeof PipelineUsage>;

export const LostReason = z.object({
  id: LostReasonId,
  code: z.string().regex(/^[a-z][a-z0-9_]{0,39}$/),
  label: text(80),
  labelAr: text(80),
  active: z.boolean(),
});
export type LostReason = z.infer<typeof LostReason>;

export const CreateLostReasonRequest = z.strictObject({
  code: z.string().regex(/^[a-z][a-z0-9_]{0,39}$/),
  label: text(80),
  labelAr: text(80),
});
export const UpdateLostReasonRequest = z.strictObject({ label: text(80), labelAr: text(80), active: z.boolean() });

// Deals ------------------------------------------------------------------------------------------

export const DealStatus = z.enum(["open", "won", "lost"]);
export type DealStatus = z.infer<typeof DealStatus>;

export const LineItem = z.object({
  description: text(200),
  /** More than 0, at most 100,000, with at most two decimals (Avenor's rule). */
  quantity: z
    .number()
    .positive()
    .max(100_000)
    .refine((q) => Math.round(q * 100) / 100 === q, "Quantity has at most two decimals."),
  unitPriceMinor: z.number().int().min(0).max(MAX_VALUE_MINOR),
  discountPercent: z.number().min(0).max(100),
  totalMinor: z.number().int().nonnegative(),
});
export type LineItem = z.infer<typeof LineItem>;

export const LineItemInput = LineItem.omit({ totalMinor: true });
export type LineItemInput = z.infer<typeof LineItemInput>;

export const StageChange = z.object({
  fromStage: z.string().nullable(),
  toStage: z.string(),
  fromStatus: DealStatus,
  toStatus: DealStatus,
  actorMembershipId: MembershipId.nullable(),
  /** `user`, `manager_override`, `reopen`, `pipeline_edit`, `agent`, `import`. */
  source: z.string(),
  reason: z.string().nullable(),
  at: IsoDateTime,
});
export type StageChange = z.infer<typeof StageChange>;

export const Deal = z.object({
  id: DealId,
  revision: z.number().int().nonnegative(),
  contactId: ContactId,
  contactName: z.string().nullable(),
  companyId: CompanyId.nullable(),
  pipelineId: PipelineId,
  stageId: StageId,
  stageName: z.string(),
  status: DealStatus,
  title: text(200),
  value: Money.nullable(),
  expectedCloseOn: z.iso.date().nullable(),
  ownerMembershipId: MembershipId,
  nextStep: z.string().nullable(),
  nextStepDueAt: IsoDateTime.nullable(),
  noNextStepReason: z.string().nullable(),
  /** An open deal with neither a next step nor a recorded reason (Avenor's "needs attention"). */
  needsAttention: z.boolean(),
  lostReasonCode: z.string().nullable(),
  lostNote: z.string().nullable(),
  sourceThreadId: ThreadId.nullable(),
  labelIds: z.array(LabelId),
  customFields: z.record(z.string(), z.json()),
  lineItems: z.array(LineItem),
  history: z.array(StageChange),
  createdAt: IsoDateTime,
  closedAt: IsoDateTime.nullable(),
});
export type Deal = z.infer<typeof Deal>;

export const CreateDealRequest = z.strictObject({
  contactId: ContactId,
  title: text(200),
  pipelineId: PipelineId.optional(),
  value: Money.optional(),
  expectedCloseOn: z.iso.date().optional(),
  nextStep: z.string().trim().min(1).max(300).optional(),
  nextStepDueAt: IsoDateTime.optional(),
  ownerMembershipId: MembershipId.optional(),
  sourceThreadId: ThreadId.optional(),
});
export type CreateDealRequest = z.infer<typeof CreateDealRequest>;

export const UpdateDealDetailsRequest = z.strictObject({
  title: text(200),
  value: Money.nullable().optional(),
  expectedCloseOn: z.iso.date().nullable().optional(),
});
export type UpdateDealDetailsRequest = z.infer<typeof UpdateDealDetailsRequest>;

export const ChangeStageRequest = z.strictObject({
  toStageId: StageId,
  overrideRequirements: z.boolean().default(false),
  reason: z.string().trim().max(500).optional(),
});
export type ChangeStageRequest = z.infer<typeof ChangeStageRequest>;

export const WinDealRequest = z.strictObject({
  overrideRequirements: z.boolean().default(false),
  reason: z.string().trim().max(500).optional(),
});
export const LoseDealRequest = z.strictObject({
  lostReasonCode: z.string().regex(/^[a-z][a-z0-9_]{0,39}$/),
  note: z.string().trim().max(1000).optional(),
});
export const ReopenDealRequest = z.strictObject({ reason: text(500) });
export const SetNextStepRequest = z.strictObject({
  nextStep: z.string().trim().max(300).nullable().optional(),
  dueAt: IsoDateTime.nullable().optional(),
  noNextStepReason: z.string().trim().max(300).nullable().optional(),
});
export const AssignDealRequest = z.strictObject({
  ownerMembershipId: MembershipId,
  reason: z.string().trim().max(500).optional(),
});
export const SetLineItemsRequest = z.strictObject({
  currency: Currency,
  items: z.array(LineItemInput).max(MAX_LINE_ITEMS),
});
export const SetDealAttributesRequest = z.strictObject({
  labelIds: z.array(LabelId).max(20).optional(),
  customFields: z.record(z.string(), z.json()).optional(),
});
export const AddDealNoteRequest = z.strictObject({ body: text(4000) });

export const DealListQuery = z.object({
  pipelineId: PipelineId.optional(),
  status: DealStatus.optional(),
  needsAttention: z
    .enum(["true", "false"])
    .transform((v) => v === "true")
    .optional(),
  contactId: ContactId.optional(),
  labelId: LabelId.optional(),
  ownerMembershipId: MembershipId.optional(),
  search: z.string().trim().min(1).max(100).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  cursor: z.string().min(1).max(256).optional(),
});
export type DealListQuery = z.infer<typeof DealListQuery>;

export const DealPage = z.object({ data: z.array(Deal), nextCursor: z.string().nullable() });
export type DealPage = z.infer<typeof DealPage>;

export const MoneyTotal = z.object({ currency: Currency, amountMinor: z.number().int() });
export const DealSummary = z.object({
  open: z.number().int(),
  needsAttention: z.number().int(),
  openTotals: z.array(MoneyTotal),
  openByStage: z.array(z.object({ stageId: StageId, count: z.number().int() })),
  openTotalsByStage: z.array(z.object({ stageId: StageId, currency: Currency, amountMinor: z.number().int() })),
  /** Won value per currency for each of the last weeks (0 = the last 7 days). */
  wonByWeek: z.array(z.object({ weeksAgo: z.number().int(), currency: Currency, amountMinor: z.number().int() })),
  wonLast30Days: z.array(MoneyTotal),
});
export type DealSummary = z.infer<typeof DealSummary>;

export const TimelineItem = z.object({
  kind: z.enum(["stage", "note", "task", "details", "assignment", "next_step"]),
  at: IsoDateTime,
  actorMembershipId: MembershipId.nullable(),
  text: z.string(),
  detail: z.string().nullable(),
});
export type TimelineItem = z.infer<typeof TimelineItem>;

export const DealNote = z.object({
  id: DealNoteId,
  authorMembershipId: MembershipId.nullable(),
  body: z.string(),
  createdAt: IsoDateTime,
});
export type DealNote = z.infer<typeof DealNote>;

// Tasks ------------------------------------------------------------------------------------------

export const TASK_TYPES = ["follow_up", "call", "whatsapp", "email", "meeting", "proposal", "other"] as const;
export const TaskType = z.enum(TASK_TYPES);
export const TASK_PRIORITIES = ["low", "normal", "high", "urgent"] as const;
export const TaskPriority = z.enum(TASK_PRIORITIES);
export const TaskStatus = z.enum(["open", "done", "cancelled"]);
export type TaskStatus = z.infer<typeof TaskStatus>;

export const Task = z.object({
  id: TaskId,
  revision: z.number().int().nonnegative(),
  title: text(200),
  description: maybe(2000),
  type: TaskType,
  priority: TaskPriority,
  dueAt: IsoDateTime.nullable(),
  remindAt: IsoDateTime.nullable(),
  reminderFiredAt: IsoDateTime.nullable(),
  assigneeMembershipId: MembershipId,
  dealId: DealId.nullable(),
  contactId: ContactId.nullable(),
  threadId: ThreadId.nullable(),
  messageId: InboxMessageId.nullable(),
  status: TaskStatus,
  outcome: z.string().nullable(),
  overdue: z.boolean(),
  /** Open, and its reminder is due or it is past its due time. */
  reminding: z.boolean(),
  createdAt: IsoDateTime,
  completedAt: IsoDateTime.nullable(),
});
export type Task = z.infer<typeof Task>;

export const CreateTaskRequest = z.strictObject({
  title: text(200),
  description: z.string().trim().max(2000).optional(),
  type: TaskType.default("follow_up"),
  priority: TaskPriority.default("normal"),
  dueAt: IsoDateTime.optional(),
  remindAt: IsoDateTime.optional(),
  assigneeMembershipId: MembershipId.optional(),
  dealId: DealId.optional(),
  contactId: ContactId.optional(),
  threadId: ThreadId.optional(),
  messageId: InboxMessageId.optional(),
});
export type CreateTaskRequest = z.infer<typeof CreateTaskRequest>;

export const UpdateTaskRequest = z.strictObject({
  title: text(200),
  description: z.string().trim().max(2000).nullable().optional(),
  type: TaskType,
  priority: TaskPriority,
  dueAt: IsoDateTime.nullable().optional(),
  remindAt: IsoDateTime.nullable().optional(),
});
export type UpdateTaskRequest = z.infer<typeof UpdateTaskRequest>;

export const CompleteTaskRequest = z.strictObject({ outcome: z.string().trim().max(1000).optional() });
export const CancelTaskRequest = z.strictObject({ reason: z.string().trim().max(1000).optional() });
export const ReassignTaskRequest = z.strictObject({ assigneeMembershipId: MembershipId });

export const TaskListQuery = z.object({
  scope: z.enum(["mine", "team", "all"]).default("mine"),
  status: TaskStatus.optional(),
  includeDone: z
    .enum(["true", "false"])
    .transform((v) => v === "true")
    .default(false),
  due: z.enum(["overdue", "today", "reminding"]).optional(),
  /** The caller's offset from UTC in minutes, so "today" ends at their midnight. */
  tzOffsetMinutes: z.coerce.number().int().min(-720).max(840).default(0),
  dealId: DealId.optional(),
  contactId: ContactId.optional(),
  threadId: ThreadId.optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  cursor: z.string().min(1).max(256).optional(),
});
export type TaskListQuery = z.infer<typeof TaskListQuery>;

export const TaskPage = z.object({ data: z.array(Task), nextCursor: z.string().nullable() });
export type TaskPage = z.infer<typeof TaskPage>;

export const TaskSummary = z.object({
  open: z.number().int(),
  overdue: z.number().int(),
  dueToday: z.number().int(),
  reminding: z.number().int(),
  doneLast7Days: z.number().int(),
  doneLast30Days: z.number().int(),
});
export type TaskSummary = z.infer<typeof TaskSummary>;

export type StageRequirement = z.infer<typeof StageRequirement>;
export type LabelColour = z.infer<typeof LabelColour>;
export type CustomFieldType = z.infer<typeof CustomFieldType>;
export type CustomFieldEntity = z.infer<typeof CustomFieldEntity>;
export type StageKind = z.infer<typeof StageKind>;
export type CreateLostReasonRequest = z.infer<typeof CreateLostReasonRequest>;
export type UpdateLostReasonRequest = z.infer<typeof UpdateLostReasonRequest>;
export type WinDealRequest = z.infer<typeof WinDealRequest>;
export type LoseDealRequest = z.infer<typeof LoseDealRequest>;
export type ReopenDealRequest = z.infer<typeof ReopenDealRequest>;
export type SetNextStepRequest = z.infer<typeof SetNextStepRequest>;
export type AssignDealRequest = z.infer<typeof AssignDealRequest>;
export type SetLineItemsRequest = z.infer<typeof SetLineItemsRequest>;
export type SetDealAttributesRequest = z.infer<typeof SetDealAttributesRequest>;
export type AddDealNoteRequest = z.infer<typeof AddDealNoteRequest>;
export type MoneyTotal = z.infer<typeof MoneyTotal>;
export type TaskType = z.infer<typeof TaskType>;
export type TaskPriority = z.infer<typeof TaskPriority>;
export type CompleteTaskRequest = z.infer<typeof CompleteTaskRequest>;
export type CancelTaskRequest = z.infer<typeof CancelTaskRequest>;
export type ReassignTaskRequest = z.infer<typeof ReassignTaskRequest>;
