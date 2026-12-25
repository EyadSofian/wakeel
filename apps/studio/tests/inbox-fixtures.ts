import type { Page } from "@playwright/test";
import { BOT, json, problem, SHOT_TIME, WS } from "./agents-fixtures";

/**
 * Mocks for the inbox screens (ADR-112 to 114): threads, one open conversation with every kind of
 * line (customer, agent, person, note, system, a failed and a possibly-delivered send), channels and
 * contacts. Arabic and mixed text is the default data; registered after `mockAgents`.
 */
export type InboxState = "default" | "empty" | "loading" | "error";

const ago = (minutes: number) => new Date(SHOT_TIME.getTime() - minutes * 60_000).toISOString();
const id = (prefix: string, n: number) => `${prefix}_01m9es2j2qzp9vvvrfg07epa${String(n).padStart(2, "0")}`;
const ME = "mem_01m7a256m0a13warwhczsjhx01";
const SARA = "mem_01m7a256m0a13warwhczsjhx03";
export const OPEN_THREAD = id("thr", 11);

const base = {
  identityId: id("cid", 1),
  cycleId: id("cyc", 1),
  aiPaused: false,
  windowClosesAt: ago(-60 * 5),
  snoozedUntil: null,
  hasFailedSend: false,
};

const THREADS = [
  {
    ...base,
    id: OPEN_THREAD,
    channelId: id("chn", 1),
    channelKind: "whatsapp",
    channelName: "خط المبيعات",
    contactId: id("ct", 1),
    displayName: "مي عبد الله",
    status: "open",
    handler: "member",
    ownerMembershipId: ME,
    unread: 2,
    preview: "متى يصل طلبي رقم ORD-2026-45123؟",
    lastDirection: "inbound",
    lastMessageAt: ago(3),
    windowState: "open",
    hasFailedSend: true,
  },
  {
    ...base,
    id: id("thr", 12),
    channelId: id("chn", 2),
    channelKind: "web_chat",
    channelName: "Website",
    contactId: null,
    displayName: "Visitor 4821",
    status: "open",
    handler: "ai",
    ownerMembershipId: null,
    unread: 0,
    preview: "Do you ship to Riyadh and how long does it take?",
    lastDirection: "outbound",
    lastMessageAt: ago(14),
    windowState: "none",
  },
  {
    ...base,
    id: id("thr", 13),
    channelId: id("chn", 3),
    channelKind: "messenger",
    channelName: "Page",
    contactId: null,
    displayName: "Omar الشريف",
    status: "open",
    handler: "unassigned",
    ownerMembershipId: null,
    unread: 1,
    preview: "السلام عليكم، عايز أعرف تفاصيل الكورس",
    lastDirection: "inbound",
    lastMessageAt: ago(42),
    windowState: "open",
  },
  {
    ...base,
    id: id("thr", 14),
    channelId: id("chn", 1),
    channelKind: "whatsapp",
    channelName: "خط المبيعات",
    contactId: id("ct", 2),
    displayName: "Sara Al-Mansouri",
    status: "pending",
    handler: "member",
    ownerMembershipId: SARA,
    unread: 0,
    preview: "تمام، هبعتلك الفاتورة النهارده",
    lastDirection: "outbound",
    lastMessageAt: ago(60 * 5),
    windowState: "tag",
  },
];

const m = (
  n: number,
  direction: "inbound" | "outbound",
  authorType: string,
  body: string | null,
  minutes: number,
  extra: object = {},
) => ({
  id: id("imsg", n),
  threadId: OPEN_THREAD,
  cycleId: id("cyc", 1),
  seq: n,
  direction,
  authorType,
  authorMembershipId: authorType === "member" ? ME : null,
  kind: authorType === "system" ? "system" : "text",
  body,
  replyToId: null,
  attachments: [],
  delivery:
    direction === "outbound" && authorType !== "system"
      ? { id: id("iout", n), state: "read", errorCode: null, errorDetail: null }
      : null,
  createdAt: ago(minutes),
  ...extra,
});

export const DETAIL = {
  thread: THREADS[0],
  contact: {
    id: id("ct", 1),
    displayName: "مي عبد الله",
    phoneE164: "+201012345678",
    email: "mai@example.test",
    language: "ar",
    ownerMembershipId: ME,
    consent: {},
    customFields: {},
    status: "active",
    createdAt: ago(60 * 24 * 9),
    updatedAt: ago(60 * 24 * 9),
  },
  cycles: [],
  messages: [
    m(1, "inbound", "customer", "السلام عليكم، طلبت من عندكم الأسبوع اللي فات وماوصلنيش", 70),
    m(2, "outbound", "agent", "أهلاً بك يا مي. ممكن رقم الطلب علشان أراجعه؟", 69),
    m(3, "inbound", "customer", "ORD-2026-45123", 66),
    m(4, "outbound", "agent", "طلبك خرج للشحن امبارح، وهيوصل خلال يومين. هحوّلك لزميلي لو محتاجة تفاصيل أكتر.", 65),
    m(5, "outbound", "system", "The agent asked for a person", 64, { kind: "system" }),
    m(6, "outbound", "system", "claimed", 40, { kind: "system" }),
    m(7, "outbound", "member", "أهلاً يا مي، أنا إيهاب من فريق المبيعات. بشوف الشحنة حالاً.", 38),
    m(8, "outbound", "member", "Tracking: https://track.example.com/orders/45123", 20, {
      delivery: {
        id: id("iout", 8),
        state: "failed",
        errorCode: "undeliverable",
        errorDetail: "The message could not be delivered. The number may not use WhatsApp.",
      },
    }),
    m(9, "outbound", "member", "ولو احتجتي أي حاجة تانية أنا موجود", 12, {
      delivery: {
        id: id("iout", 9),
        state: "unknown",
        errorCode: "delivery_unknown",
        errorDetail: "The request did not complete.",
      },
    }),
    m(10, "inbound", "customer", "متى يصل طلبي رقم ORD-2026-45123؟", 3),
  ],
  notes: [
    {
      id: id("inote", 1),
      threadId: OPEN_THREAD,
      authorMembershipId: SARA,
      body: "عميلة مميزة، آخر طلب 3 مرات. لو في تأخير نعوضها بكوبون.",
      mentions: [],
      createdAt: ago(30),
    },
  ],
  agent: { botId: BOT, conversationId: "conv_01m9es2j2qzp9vvvrfg07epa41" },
  ticket: { id: id("tkt", 1), number: 42, status: "open" } as { id: string; number: number; status: string } | null,
  nextBeforeSeq: null,
  lastSeq: 10,
};

export const CHANNELS = [
  {
    id: id("chn", 1),
    kind: "whatsapp",
    name: "خط المبيعات",
    status: "active",
    health: "healthy",
    healthDetail: "+20 101 234 5678",
    botId: null,
    bridgeConnectionId: null,
    settings: {},
    hasSecrets: true,
    webhookUrl: "https://api.wakeelk.org/hooks/whatsapp/v1/chn_01m9es2j2qzp9vvvrfg07epa01",
    lastReceivedAt: ago(3),
    createdAt: ago(60 * 24 * 30),
  },
  {
    id: id("chn", 2),
    kind: "web_chat",
    name: "Website",
    status: "active",
    health: "unknown",
    healthDetail: null,
    botId: null,
    bridgeConnectionId: null,
    settings: {},
    hasSecrets: true,
    webhookUrl: "https://api.wakeelk.org/chat/v1/chn_01m9es2j2qzp9vvvrfg07epa02.js",
    lastReceivedAt: ago(14),
    createdAt: ago(60 * 24 * 20),
  },
  {
    id: id("chn", 3),
    kind: "messenger",
    name: "Page",
    status: "paused",
    health: "warning",
    healthDetail: "The access token is not valid. Reconnect the channel.",
    botId: null,
    bridgeConnectionId: null,
    settings: {},
    hasSecrets: true,
    webhookUrl: "https://api.wakeelk.org/hooks/messenger/v1/chn_01m9es2j2qzp9vvvrfg07epa03",
    lastReceivedAt: null,
    createdAt: ago(60 * 24 * 5),
  },
];

const CONTACTS = [
  {
    id: id("ct", 1),
    displayName: "مي عبد الله",
    phoneE164: "+201012345678",
    email: "mai@example.test",
    language: "ar",
    ownerMembershipId: ME,
    consent: {},
    customFields: {},
    status: "active",
    createdAt: ago(60 * 24 * 9),
    updatedAt: ago(60),
  },
  {
    id: id("ct", 2),
    displayName: "Sara Al-Mansouri",
    phoneE164: "+971501234567",
    email: "sara@oasis.example",
    language: "en",
    ownerMembershipId: null,
    consent: {},
    customFields: {},
    status: "active",
    createdAt: ago(60 * 24 * 8),
    updatedAt: ago(60),
  },
  {
    id: id("ct", 3),
    displayName: "محمد Al-Rashid (مشتري)",
    phoneE164: null,
    email: null,
    language: "ar",
    ownerMembershipId: null,
    consent: {},
    customFields: {},
    status: "active",
    createdAt: ago(60 * 24 * 2),
    updatedAt: ago(60),
  },
];

export const COUNTS = { mine: 1, unassigned: 1, all: 4, ai: 1, snoozed: 0, pending: 1, failedSends: 1 };

export async function mockInbox(page: Page, state: InboxState) {
  const waits = state === "loading";
  const fail = state === "error";
  const empty = state === "empty";
  // The EventSource never ends; answer it with an empty stream so the page settles.
  await page.route(`**/v1/workspaces/${WS}/inbox/events`, (route) =>
    route.fulfill({ status: 200, contentType: "text/event-stream", body: ": connected\n\n" }),
  );
  await page.route(`**/v1/workspaces/${WS}/inbox/counts`, (route) =>
    waits
      ? undefined
      : fail
        ? json(route, 500, problem)
        : json(
            route,
            200,
            empty ? { mine: 0, unassigned: 0, all: 0, ai: 0, snoozed: 0, pending: 0, failedSends: 0 } : COUNTS,
          ),
  );
  await page.route(`**/v1/workspaces/${WS}/inbox/threads?**`, (route) =>
    waits
      ? undefined
      : fail
        ? json(route, 500, problem)
        : json(route, 200, { data: empty ? [] : THREADS, nextCursor: null }),
  );
  await page.route(`**/v1/workspaces/${WS}/inbox/threads/${OPEN_THREAD}?**`, (route) =>
    waits ? undefined : json(route, 200, DETAIL),
  );
  await page.route(`**/v1/workspaces/${WS}/inbox/threads/${OPEN_THREAD}/read`, (route) =>
    route.fulfill({ status: 204 }),
  );
  await page.route(`**/v1/workspaces/${WS}/channels`, (route) =>
    waits
      ? undefined
      : fail
        ? json(route, 500, problem)
        : json(route, 200, { data: state === "empty" ? [] : CHANNELS, nextCursor: null }),
  );
  await page.route(`**/v1/workspaces/${WS}/contacts**`, (route) =>
    waits
      ? undefined
      : fail
        ? json(route, 500, problem)
        : json(route, 200, { data: empty ? [] : CONTACTS, nextCursor: null }),
  );
}
