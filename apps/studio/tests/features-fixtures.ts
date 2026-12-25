import type { Page } from "@playwright/test";
import { BOT, json, problem, SHOT_TIME, SPEC, WS } from "./agents-fixtures";

/**
 * Mocks for the screens of p32-4 (ADR-099): an agent's versions, and the rest as they land. They
 * are registered after `mockAgents`, so they win for their own paths and pass everything else on.
 * Arabic and mixed text is the default data.
 */

export type FeatureState = "default" | "empty" | "loading" | "error";

const ago = (minutes: number) => new Date(SHOT_TIME.getTime() - minutes * 60_000).toISOString();
const author = { id: "usr_01m7a256m0a13warwhczsjhx9a", name: "Eyad Sofian" };

const V3 = "ver_01m9es2j2qzp9vvvrfg07epa31";
const V2 = "ver_01m9es2j2qzp9vvvrfg07epa32";
const V1 = "ver_01m9es2j2qzp9vvvrfg07epa33";

export const VERSIONS = [
  {
    id: V3,
    number: 3,
    label: "عروض رمضان",
    notes: "أضفنا أداة فتح التذاكر، وغيّرنا التحية، وصار الرد بلهجة العميل.",
    definitionHash: "c3",
    createdBy: author,
    createdAt: ago(90),
    live: true,
  },
  {
    id: V2,
    number: 2,
    label: "Shorter replies",
    notes: "Replies stay under three sentences unless the customer asks for detail.",
    definitionHash: "c2",
    createdBy: { id: "usr_01m7a256m0a13warwhczsjhx9b", name: "مي عبد الله" },
    createdAt: ago(60 * 26),
    live: false,
  },
  {
    id: V1,
    number: 1,
    label: "First",
    notes: "",
    definitionHash: "c1",
    createdBy: null,
    createdAt: ago(60 * 72),
    live: false,
  },
];

const [ordersTool] = SPEC.tools;
const DEFINITIONS: Record<string, unknown> = {
  [V3]: SPEC,
  [V2]: {
    ...SPEC,
    greeting: "أهلاً بك، بماذا أخدمك؟",
    instructions: `${SPEC.instructions}\n- اجعل ردك في ثلاث جمل على الأكثر.`,
    tools: [ordersTool],
    starters: ["متى يصل طلبي؟"],
  },
  [V1]: { ...SPEC, tools: [ordersTool], subagents: [], starters: [] },
};

/** `GET/POST …/bots/:botId/versions…`; `empty` has none, `loading` never answers, `error` is a 500. */
export async function mockVersions(page: Page, state: FeatureState) {
  const base = `/v1/workspaces/${WS}/bots/${BOT}/versions`;
  await page.route(`**${base}**`, async (route) => {
    const url = new URL(route.request().url());
    const method = route.request().method();
    if (url.pathname === base && method === "GET") {
      if (state === "loading") return;
      if (state === "error") return json(route, 500, problem);
      const cursor = Number(url.searchParams.get("cursor") ?? Number.POSITIVE_INFINITY);
      const limit = Number(url.searchParams.get("limit") ?? 50);
      const below = (state === "empty" ? [] : VERSIONS).filter((v) => v.number < cursor);
      return json(route, 200, { data: below.slice(0, limit), nextCursor: null });
    }
    const id = url.pathname.slice(base.length + 1).split("/")[0] ?? "";
    const version = VERSIONS.find((v) => v.id === id);
    if (!version) return json(route, 404, { ...problem, status: 404, code: "not_found", title: "Not found" });
    if (url.pathname.endsWith("/rollback")) return json(route, 200, { ...version, live: true });
    if (url.pathname.endsWith("/restore")) return json(route, 200, { removedWorkflows: [], rev: 8 });
    return json(route, 200, { ...version, definition: DEFINITIONS[id] });
  });
}

export const CONVERSATION = "conv_01m9es2j2qzp9vvvrfg07epa41";
const RUN_TURN = "turn_01m9es2j2qzp9vvvrfg07epa03";
const person = (id: string, externalId: string, name: string | null) => ({
  id: `eu_01m9es2j2qzp9vvvrfg07epa${id}`,
  externalId,
  name,
});
const whatsapp = { connectionId: "conn_01m9es2j2qzp9vvvrfg07epa51", connectionName: "WhatsApp · Chatwoot" };

export const CONVERSATIONS = [
  {
    id: CONVERSATION,
    ...whatsapp,
    status: "idle",
    lastActivityAt: ago(2),
    hasError: false,
    user: person("61", "+201001234567", "مي عبد الله"),
    inboxThreadId: "thr_01m9es2j2qzp9vvvrfg07epa11",
  },
  {
    id: "conv_01m9es2j2qzp9vvvrfg07epa42",
    ...whatsapp,
    status: "handed_off",
    lastActivityAt: ago(35),
    hasError: false,
    user: person("62", "+966501112233", "Khalid Al-Harbi"),
    inboxThreadId: null,
  },
  {
    id: "conv_01m9es2j2qzp9vvvrfg07epa43",
    connectionId: "conn_01m9es2j2qzp9vvvrfg07epa52",
    connectionName: "Website chat",
    status: "ended",
    lastActivityAt: ago(60 * 5),
    hasError: true,
    user: person("63", "visitor-8841", null),
    inboxThreadId: null,
  },
  {
    id: "conv_01m9es2j2qzp9vvvrfg07epa44",
    ...whatsapp,
    status: "waiting_input",
    lastActivityAt: ago(60 * 26),
    hasError: false,
    user: person("64", "+201229876543", "أحمد سمير"),
    inboxThreadId: null,
  },
];

const text = (seq: number, direction: "in" | "out", body: string, turnId?: string) => ({
  id: `msg_01m9es2j2qzp9vvvrfg07ep${String(seq).padStart(3, "0")}`,
  conversationId: CONVERSATION,
  seq,
  direction,
  payload: { type: "text", text: body },
  citations: [],
  ...(turnId ? { turnId } : {}),
  createdAt: ago(10 - seq),
});

const TRANSCRIPT = [
  text(1, "in", "السلام عليكم، متى يصل طلبي رقم 10482؟"),
  text(2, "out", "وعليكم السلام يا مي. طلبك رقم 10482 خرج للشحن صباح اليوم، ويصل غدًا بين 2 و6 مساءً.", RUN_TURN),
  text(3, "in", "Can I change the delivery address?"),
  text(
    4,
    "out",
    "Yes, until the courier picks it up. Send me the new address and I will update the order.",
    "turn_01m9es2j2qzp9vvvrfg07epa09",
  ),
  text(5, "in", "شكرًا، العنوان الجديد: مدينة نصر، شارع عباس العقاد ٢٢"),
];

/** `GET …/bots/:botId/conversations[/:id]`; search and filters narrow the list the way the API does. */
export async function mockConversations(page: Page, state: FeatureState) {
  const base = `/v1/workspaces/${WS}/bots/${BOT}/conversations`;
  await page.route(`**${base}**`, async (route) => {
    const url = new URL(route.request().url());
    if (state === "loading") return;
    if (state === "error") return json(route, 500, problem);
    if (url.pathname === base) {
      const q = url.searchParams;
      const search = q.get("search")?.toLowerCase();
      const data = (state === "empty" ? [] : CONVERSATIONS).filter(
        (c) =>
          (q.get("hasError") !== "true" || c.hasError) &&
          (q.get("handedOff") !== "true" || c.status === "handed_off") &&
          (!search || `${c.user.name ?? ""} ${c.user.externalId}`.toLowerCase().includes(search)),
      );
      return json(route, 200, { data, nextCursor: null });
    }
    const conversation = CONVERSATIONS.find((c) => url.pathname.endsWith(c.id));
    if (!conversation) return json(route, 404, { ...problem, status: 404, code: "not_found", title: "Not found" });
    return json(route, 200, {
      conversation,
      messages: conversation.id === CONVERSATION ? TRANSCRIPT : [],
      nextCursor: null,
    });
  });
}

/** The agent's secrets: the help desk token the ticket tool reads, and a value whose tool was removed. */
export const SECRETS = [
  {
    key: "HELPDESK_TOKEN",
    secret: true,
    description: null,
    declared: true,
    draft: { set: false, value: null, updatedAt: null },
    production: { set: true, value: null, updatedAt: ago(60 * 30) },
  },
  {
    key: "OLD_CRM_KEY",
    secret: true,
    description: null,
    declared: false,
    draft: { set: true, value: null, updatedAt: ago(60 * 24 * 9) },
    production: { set: false, value: null, updatedAt: null },
  },
];

export const AGENT_FILE = { format: "wakeel.agent", formatVersion: 1, exportedAt: SHOT_TIME.toISOString(), spec: SPEC };

/** `…/bots/:botId/config[/:env/:key]` and `…/export`; writes answer 204. */
export async function mockAgentSettings(page: Page, state: FeatureState) {
  const bot = `/v1/workspaces/${WS}/bots/${BOT}`;
  await page.route(`**${bot}/config**`, async (route) => {
    if (route.request().method() !== "GET") return route.fulfill({ status: 204, body: "" });
    if (state === "loading") return;
    if (state === "error") return json(route, 500, problem);
    return json(route, 200, { data: state === "empty" ? [] : SECRETS, nextCursor: null });
  });
  await page.route(`**${bot}/export`, (route) => json(route, 200, AGENT_FILE));
}

const auditEntry = (n: number, minutes: number, action: string, actor: string, meta: Record<string, unknown> = {}) => ({
  id: `aud_01m9es2j2qzp9vvvrfg07ep${String(n).padStart(3, "0")}`,
  at: ago(minutes),
  actor: { type: "user", id: actor },
  action,
  target: action.startsWith("bot.") || action.startsWith("config_var.") ? { type: "bot", id: BOT } : null,
  meta,
  ip: null,
});
const AHMED = "usr_01m7a256m0a13warwhczsjhx02";
const SARA = "usr_01m7a256m0a13warwhczsjhx03";

export const AUDIT = [
  auditEntry(1, 12, "bot.rolled_back", AHMED, { number: 2 }),
  auditEntry(2, 40, "config_var.set", SARA, { key: "HELPDESK_TOKEN", env: "production", secret: true }),
  auditEntry(3, 95, "bot.published", AHMED, { number: 3, label: "عروض رمضان" }),
  auditEntry(4, 60 * 5, "member.role_changed", SARA),
  auditEntry(5, 60 * 26, "api_key.created", SARA),
  auditEntry(6, 60 * 50, "bot.restored", AHMED, { number: 1 }),
  auditEntry(7, 60 * 72, "invitation.created", SARA),
];

/** `GET …/audit-log` with the screen's filters applied the way the API does. */
export async function mockAudit(page: Page, state: FeatureState) {
  await page.route(`**/v1/workspaces/${WS}/audit-log**`, (route) => {
    if (state === "loading") return;
    if (state === "error") return json(route, 500, problem);
    const q = new URL(route.request().url()).searchParams;
    const prefixes = q.get("action")?.split(",") ?? [];
    const actor = q.get("actor");
    const data = (state === "empty" ? [] : AUDIT).filter(
      (e) =>
        (prefixes.length === 0 || prefixes.some((p) => e.action.startsWith(p))) && (!actor || e.actor.id === actor),
    );
    return json(route, 200, { data, nextCursor: null });
  });
}

const counts = (conversations: number, llmTokens: number) => ({
  conversations,
  llmTokens,
  embeddingTokens: 0,
  codeMs: 0,
  webhookDeliveries: 0,
});

/** `GET …/usage?days=`: a week that grows, with test traffic beside it; `empty` has none. */
export async function mockUsage(page: Page, state: FeatureState) {
  await page.route(`**/v1/workspaces/${WS}/usage**`, (route) => {
    if (state === "loading") return;
    if (state === "error") return json(route, 500, problem);
    const days = Number(new URL(route.request().url()).searchParams.get("days") ?? 30);
    const list = Array.from({ length: days }, (_, i) => {
      const day = new Date(SHOT_TIME.getTime() - (days - 1 - i) * 86_400_000).toISOString().slice(0, 10);
      // A steady climb with a weekly rhythm (quieter at the weekend).
      const c = state === "empty" ? 0 : 18 + Math.round(i * 0.9) + (i % 7 === 5 || i % 7 === 6 ? -6 : 0);
      return { day, live: counts(c, c * 2400), test: counts(state === "empty" ? 0 : 3, state === "empty" ? 0 : 5200) };
    });
    return json(route, 200, {
      from: list[0]?.day,
      until: list.at(-1)?.day,
      days: list,
      agents:
        state === "empty"
          ? []
          : [
              { botId: BOT, conversations: 640, llmTokens: 1_536_000 },
              { botId: "bot_01m9es2j2qzp9vvvrfg07epa99", conversations: 41, llmTokens: 98_400 },
            ],
    });
  });
}

/** Two-step verification on, so the shot shows turning it off and signing out other devices. */
export async function mockSecurityOn(page: Page, state: FeatureState) {
  await page.route("**/v1/auth/mfa", (route) =>
    state === "loading" ? undefined : json(route, 200, { enabled: state !== "empty" }),
  );
}

const KB = "kb_01m9es2j2qzp9vvvrfg07epa02";
const sourceBase = { status: "ready", revision: "1", failed: 0, error: null, lastFailure: null, stages: [] };

/** A knowledge base with an uploaded PDF (downloadable) and a website (not). */
export async function mockKnowledgeFiles(page: Page, state: FeatureState) {
  const base = `/v1/workspaces/${WS}/bots/${BOT}/knowledge-bases`;
  await page.route(`**${base}**`, (route) => {
    const path = new URL(route.request().url()).pathname;
    if (state === "loading") return;
    if (state === "error") return json(route, 500, problem);
    if (path === base)
      return json(route, 200, {
        data: [
          {
            id: KB,
            botId: BOT,
            name: "مركز المساعدة",
            embeddingModel: "openai:text-embedding-3-large",
            description: "",
            settings: {},
            revision: "1",
          },
        ],
        nextCursor: null,
      });
    if (path === `${base}/${KB}`)
      return json(route, 200, {
        id: KB,
        botId: BOT,
        name: "مركز المساعدة",
        embeddingModel: "openai:text-embedding-3-large",
        description: "",
        settings: {},
        revision: "1",
      });
    if (path.endsWith("/sources"))
      return json(route, 200, {
        data:
          state === "empty"
            ? []
            : [
                {
                  ...sourceBase,
                  id: "src_01m9es2j2qzp9vvvrfg07epa61",
                  label: "سياسة الاسترجاع 2026.pdf",
                  kind: "file",
                  lastSyncedAt: ago(60 * 20),
                  documents: 1,
                  ready: 1,
                  fileId: "file_01m9es2j2qzp9vvvrfg07epa62",
                },
                {
                  ...sourceBase,
                  id: "src_01m9es2j2qzp9vvvrfg07epa63",
                  label: "https://oasis.example/help",
                  kind: "crawl",
                  lastSyncedAt: ago(60 * 5),
                  documents: 24,
                  ready: 24,
                  fileId: null,
                },
              ],
        nextCursor: null,
      });
    return json(route, 200, { data: [], nextCursor: null });
  });
}
