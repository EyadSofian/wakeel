import type { Page } from "@playwright/test";
import { json, problem, SHOT_TIME, WS } from "./agents-fixtures";

/**
 * Mocks for the CRM screens (ADR-115): a pipeline with its stages, deals in Arabic and English with
 * values in two currencies, one open deal with a history, tasks (one late, one with a reminder), and
 * the settings lists. Registered after `mockAgents`.
 */
export type CrmState = "default" | "empty" | "loading" | "error";

const ago = (minutes: number) => new Date(SHOT_TIME.getTime() - minutes * 60_000).toISOString();
const id = (prefix: string, n: number) => `${prefix}_01m9es2j2qzp9vvvrfg07epa${String(n).padStart(2, "0")}`;
const ME = "mem_01m7a256m0a13warwhczsjhx01";
export const OPEN_DEAL = id("deal", 1);
const PIPE = id("pip", 1);

const stage = (n: number, name: string, nameAr: string, kind: string, requirements: string[] = []) => ({
  id: id("stg", n),
  name,
  nameAr,
  kind,
  position: n,
  probability: null,
  requirements,
  archived: false,
});

const PIPELINE = {
  id: PIPE,
  name: "Sales",
  isDefault: true,
  archived: false,
  revision: 3,
  stages: [
    stage(1, "New", "جديد", "open"),
    stage(2, "Contacted", "تم التواصل", "open"),
    stage(3, "Qualified", "مؤهل", "open"),
    stage(4, "Proposal", "عرض سعر", "open", ["value"]),
    stage(5, "Negotiation", "تفاوض", "open", ["value", "expected_close"]),
    stage(6, "Won", "تم الفوز", "won"),
    stage(7, "Lost", "خسارة", "lost"),
  ],
};

const deal = (n: number, over: Record<string, unknown>) => ({
  id: id("deal", n),
  revision: 2,
  contactId: id("ct", n),
  contactName: "مي عبد الله",
  companyId: null,
  pipelineId: PIPE,
  stageId: id("stg", 1),
  stageName: "New",
  status: "open",
  title: "دبلومة تحليل البيانات",
  value: null,
  expectedCloseOn: null,
  ownerMembershipId: ME,
  nextStep: null,
  nextStepDueAt: null,
  noNextStepReason: null,
  needsAttention: true,
  lostReasonCode: null,
  lostNote: null,
  sourceThreadId: null,
  labelIds: [],
  customFields: {},
  lineItems: [],
  history: [],
  createdAt: ago(60 * 24 * 3),
  closedAt: null,
  ...over,
});

export const DEALS = [
  deal(1, {
    stageId: id("stg", 4),
    stageName: "Proposal",
    value: { amountMinor: 4_500_000, currency: "EGP" },
    nextStep: "إرسال عرض السعر النهائي",
    nextStepDueAt: ago(-60 * 20),
    needsAttention: false,
    history: [
      {
        fromStage: null,
        toStage: "New",
        fromStatus: "open",
        toStatus: "open",
        actorMembershipId: ME,
        source: "created",
        reason: null,
        at: ago(60 * 24 * 3),
      },
      {
        fromStage: "New",
        toStage: "Contacted",
        fromStatus: "open",
        toStatus: "open",
        actorMembershipId: ME,
        source: "user",
        reason: null,
        at: ago(60 * 24 * 2),
      },
      {
        fromStage: "Contacted",
        toStage: "Proposal",
        fromStatus: "open",
        toStatus: "open",
        actorMembershipId: ME,
        source: "manager_override",
        reason: "اتفاق شفهي",
        at: ago(60 * 5),
      },
    ],
  }),
  deal(2, {
    contactName: "Layla Hassan",
    title: "Annual support plan",
    stageId: id("stg", 2),
    stageName: "Contacted",
    value: { amountMinor: 1_200_000, currency: "SAR" },
    needsAttention: true,
  }),
  deal(3, {
    contactName: "أحمد سمير",
    title: "تدريب فريق المبيعات",
    stageId: id("stg", 3),
    stageName: "Qualified",
    nextStep: "مكالمة تعريفية",
    needsAttention: false,
  }),
  deal(4, {
    contactName: "Omar Khaled",
    title: "Workshop for 40 people",
    stageId: id("stg", 5),
    stageName: "Negotiation",
    value: { amountMinor: 9_800_000, currency: "EGP" },
    expectedCloseOn: "2026-12-30",
    noNextStepReason: "ينتظر موافقة الإدارة",
    needsAttention: false,
  }),
  deal(5, { contactName: "سارة محمود", title: "اشتراك سنوي", stageId: id("stg", 1), stageName: "New" }),
];

export const SUMMARY = {
  open: 5,
  needsAttention: 3,
  openTotals: [
    { currency: "EGP", amountMinor: 14_300_000 },
    { currency: "SAR", amountMinor: 1_200_000 },
  ],
  openByStage: [
    { stageId: id("stg", 1), count: 2 },
    { stageId: id("stg", 2), count: 1 },
    { stageId: id("stg", 3), count: 1 },
    { stageId: id("stg", 4), count: 1 },
    { stageId: id("stg", 5), count: 1 },
  ],
  openTotalsByStage: [
    { stageId: id("stg", 4), currency: "EGP", amountMinor: 4_500_000 },
    { stageId: id("stg", 5), currency: "EGP", amountMinor: 9_800_000 },
    { stageId: id("stg", 2), currency: "SAR", amountMinor: 1_200_000 },
  ],
  wonByWeek: [],
  wonLast30Days: [{ currency: "EGP", amountMinor: 6_200_000 }],
};

const task = (n: number, over: Record<string, unknown>) => ({
  id: id("task", n),
  revision: 0,
  title: "متابعة مي بخصوص عرض السعر",
  description: null,
  type: "whatsapp",
  priority: "normal",
  dueAt: ago(-60 * 3),
  remindAt: null,
  reminderFiredAt: null,
  assigneeMembershipId: ME,
  dealId: OPEN_DEAL,
  contactId: null,
  threadId: null,
  messageId: null,
  status: "open",
  outcome: null,
  overdue: false,
  reminding: false,
  createdAt: ago(60 * 24),
  completedAt: null,
  ...over,
});

const TASKS = [
  task(1, {
    title: "اتصال بأحمد قبل نهاية الأسبوع",
    type: "call",
    priority: "high",
    dueAt: ago(60 * 5),
    overdue: true,
    reminding: true,
  }),
  task(2, {
    title: "Send the signed contract",
    type: "email",
    dueAt: ago(-60 * 2),
    remindAt: ago(30),
    reminding: true,
  }),
  task(3, { title: "متابعة مي بخصوص عرض السعر" }),
  task(4, { title: "Book a demo for Layla", type: "meeting", dueAt: null, dealId: id("deal", 2) }),
  task(5, { title: "إرسال الفاتورة", type: "other", status: "done", completedAt: ago(60), dueAt: ago(60 * 3) }),
];

const REASONS = [
  ["no_response", "No response", "لا يوجد رد"],
  ["price", "Price", "السعر"],
  ["competitor", "Chose a competitor", "اختار منافسًا"],
  ["not_qualified", "Not qualified", "غير مؤهل"],
  ["timing", "Bad timing", "توقيت غير مناسب"],
  ["not_suitable", "Not suitable", "غير مناسب"],
  ["other", "Other", "أخرى"],
].map(([code, label, labelAr], i) => ({ id: id("lrs", i + 1), code, label, labelAr, active: true }));

const LABELS = [
  { id: id("lbl", 1), name: "VIP", colour: "success", appliesTo: "both", revision: 0, contactCount: 4, dealCount: 2 },
  { id: id("lbl", 2), name: "شركات", colour: "info", appliesTo: "both", revision: 0, contactCount: 9, dealCount: 3 },
];

const FIELDS = [
  {
    id: id("cfd", 1),
    entity: "deal",
    key: "seats",
    label: "Seats",
    labelAr: null,
    type: "number",
    options: [],
    required: false,
    archived: false,
  },
  {
    id: id("cfd", 2),
    entity: "contact",
    key: "city",
    label: "المدينة",
    labelAr: null,
    type: "select",
    options: ["القاهرة", "الرياض"],
    required: false,
    archived: false,
  },
];

const TIMELINE = [
  { kind: "stage", at: ago(60 * 5), actorMembershipId: ME, text: "Contacted → Proposal", detail: "اتفاق شفهي" },
  {
    kind: "note",
    at: ago(60 * 9),
    actorMembershipId: ME,
    text: "طلبت خصمًا على المجموعة، وافقنا على 10%.",
    detail: null,
  },
  { kind: "task", at: ago(60 * 24), actorMembershipId: ME, text: "متابعة مي بخصوص عرض السعر", detail: null },
  { kind: "stage", at: ago(60 * 24 * 3), actorMembershipId: ME, text: "New", detail: null },
];

export async function mockCrm(page: Page, state: CrmState) {
  const waits = state === "loading";
  const fail = state === "error";
  const empty = state === "empty";
  const wrap = (route: Parameters<Parameters<Page["route"]>[1]>[0], body: unknown) =>
    waits ? undefined : fail ? json(route, 500, problem) : json(route, 200, body);
  const w = `**/v1/workspaces/${WS}`;
  await page.route(`${w}/pipelines`, (r) => wrap(r, { data: [PIPELINE], nextCursor: null }));
  await page.route(`${w}/deals/summary**`, (r) =>
    wrap(
      r,
      empty
        ? {
            ...SUMMARY,
            open: 0,
            needsAttention: 0,
            openTotals: [],
            openByStage: [],
            openTotalsByStage: [],
            wonLast30Days: [],
          }
        : SUMMARY,
    ),
  );
  await page.route(`${w}/deals?**`, (r) => wrap(r, { data: empty ? [] : DEALS, nextCursor: null }));
  await page.route(`${w}/deals/${OPEN_DEAL}`, (r) => wrap(r, DEALS[0]));
  await page.route(`${w}/deals/${OPEN_DEAL}/timeline`, (r) => wrap(r, { data: TIMELINE, nextCursor: null }));
  await page.route(`${w}/tasks?**`, (r) => wrap(r, { data: empty ? [] : TASKS, nextCursor: null }));
  await page.route(`${w}/tasks/summary**`, (r) =>
    wrap(r, { open: 4, overdue: 1, dueToday: 2, reminding: 2, doneLast7Days: 1, doneLast30Days: 6 }),
  );
  await page.route(`${w}/lost-reasons`, (r) => wrap(r, { data: REASONS, nextCursor: null }));
  await page.route(`${w}/labels**`, (r) => wrap(r, { data: LABELS, nextCursor: null }));
  await page.route(`${w}/custom-fields**`, (r) => wrap(r, { data: FIELDS, nextCursor: null }));
}

/** One published card and one draft, for the card library's "Your cards" tab (ADR-116). */
export async function mockCards(page: Page) {
  const tool = (name: string) => ({
    kind: "http",
    name,
    description: "Turns a customer's voice note into text through the company's own service.",
    method: "POST",
    url: "https://stt.example.com/transcribe",
    headers: {},
    input: { type: "object", properties: { audioUrl: { type: "string" } }, required: ["audioUrl"] },
    timeoutMs: 10_000,
    approval: "never",
  });
  const manifest = (name: string, title: string, titleAr: string, pack: string | null) => ({
    manifestVersion: 1,
    name,
    title,
    titleAr,
    description: "Turns a customer's voice note into text through the company's own service.",
    category: "voice",
    pack,
    inputs: [{ name: "audioUrl", label: "Audio", type: "file" }],
    outputs: [{ name: "text", label: "Text", type: "text" }],
    permissions: ["network"],
    tool: tool(name),
  });
  const card = (n: number, status: string, version: number, m: unknown) => ({
    id: id("acd", n),
    revision: 1,
    version,
    status,
    manifest: m,
    createdAt: ago(60 * 24),
    updatedAt: ago(60),
  });
  await page.route(`**/v1/workspaces/${WS}/cards`, (route) =>
    json(route, 200, {
      data: [
        card(1, "published", 3, manifest("transcribe_voice", "Transcribe voice note", "تفريغ رسالة صوتية", "Voice")),
        card(2, "draft", 1, manifest("voice_reply", "Voice reply", "رد صوتي", "Voice")),
      ],
      nextCursor: null,
    }),
  );
}
