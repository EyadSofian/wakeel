import { fileURLToPath } from "node:url";
import type { Page, Route } from "@playwright/test";
import { type MockState, mockApi, WS } from "./mock-api";

export { WS };

/**
 * Mocks for the Studio v2 agent screens (ADR-079 §3), shared by the screenshot review
 * (agents-shots.spec.ts) and the Build motion review (motion-build.spec.ts). Arabic and mixed text
 * is the default data.
 */

export const SHOTS_DIR = fileURLToPath(new URL("../.shots", import.meta.url));
export const SHOT_TIME = new Date("2026-12-10T10:00:00.000Z");
export const BOT = "bot_01m9es2j2qzp9vvvrfg07epa01";
const KB = "kb_01m9es2j2qzp9vvvrfg07epa02";
const TURN = "turn_01m9es2j2qzp9vvvrfg07epa03";
const CONV = "conv_01m9es2j2qzp9vvvrfg07epa04";
const TBL = "tbl_01m9es2j2qzp9vvvrfg07epa05";
export const SIZES: [number, number][] = [
  [1440, 900],
  [1280, 720],
];

export const SPEC = {
  specVersion: 1,
  name: "مساعد خدمة العملاء",
  summary: "يجيب عن أسئلة الطلبات والشحن والاسترجاع، ويحوّل المحادثة إلى موظف عند الحاجة.",
  appearance: { icon: "headset", color: "logic" },
  language: "auto",
  instructions:
    "أنت مساعد خدمة العملاء لمتجر إلكتروني.\n\n## دورك\nتجيب عن أسئلة العملاء عن حالة الطلب والشحن والاسترجاع وطرق الدفع.\n\n## القواعد\n- لا تذكر موعدًا أو سياسة إلا من مركز المساعدة أو جدول الطلبات.\n- إذا طلب العميل فتح شكوى، استخدم أداة التذاكر بعد موافقة الفريق.",
  greeting: "مرحبًا، كيف يمكنني مساعدتك اليوم؟",
  model: { id: "gpt-6.1-terra", fallbacks: ["claude-sonnet-5-5"], reasoning: "low" },
  knowledge: [
    {
      kbId: KB,
      name: "help_center",
      description: "Shipping, returns and payment policies, in Arabic and English.",
      topK: 6,
      autoRetrieve: true,
    },
  ],
  tools: [
    {
      kind: "table",
      name: "orders",
      description: "Order status and delivery estimate by order number.",
      approval: "never",
      tableId: TBL,
      access: "read",
    },
    {
      kind: "http",
      name: "open_ticket",
      description: "Opens a support ticket in the help desk for the team to follow up.",
      approval: "always",
      method: "POST",
      url: "https://helpdesk.example.com/api/tickets",
      headers: {
        Authorization: { secret: "HELPDESK_TOKEN" },
        "X-Customer-Identity": { endUser: "credential", prefix: "Bearer " },
      },
      input: {
        type: "object",
        properties: {
          order: { type: "string", description: "Order number" },
          issue: { type: "string", description: "What went wrong" },
        },
        required: ["order", "issue"],
      },
      timeoutMs: 10000,
    },
    {
      kind: "handoff",
      name: "talk_to_human",
      description: "Passes the chat to a support agent when the customer asks for one.",
      approval: "never",
    },
  ],
  subagents: [
    {
      name: "returns_helper",
      description: "Checks whether an order can be returned and explains the next steps.",
      instructions:
        "Check the order against the return policy in the help center and explain the steps to the customer.",
      tools: ["orders"],
      knowledge: ["help_center"],
    },
  ],
  limits: { modelCalls: 12, toolCalls: 24, turnSeconds: 120 },
  starters: ["أين طلبي؟", "ما سياسة الاسترجاع؟", "هل الشحن مجاني؟"],
  tests: [],
};

const INT = "int_01m9es2j2qzp9vvvrfg07epa06";
/** ADR-120: an Odoo account and a card that finds a course in it. */
const ODOO_CONNECTION = {
  id: INT,
  provider: "odoo",
  name: "Odoo · Academy",
  status: "connected",
  statusDetail: null,
  settings: { url: "https://academy.odoo.example.test", database: "academy", login: "bot@academy.example.test" },
  revision: 1,
  lastCheckedAt: SHOT_TIME.toISOString(),
  createdAt: SHOT_TIME.toISOString(),
  updatedAt: SHOT_TIME.toISOString(),
};
/** ADR-130: a mailbox, an e-mail card, team alerts and the silent-customer follow-up. */
const MAILBOX = {
  ...ODOO_CONNECTION,
  provider: "email",
  name: "بريد الدعم",
  settings: { host: "smtp.example.test", port: 465, username: "bot@example.test", fromEmail: "bot@example.test" },
};
const EMAIL_SPEC = {
  tools: [
    {
      kind: "connector",
      name: "email_document",
      description: "E-mails the customer a Word file with the quiz result and the correction of every question.",
      approval: "confirm",
      connector: "email",
      action: "send_document",
      connectionId: INT,
      fixed: { recipient: "user" },
      input: { type: "object", properties: { title: { type: "string" } }, required: ["title"] },
    },
  ],
  alerts: {
    connectionId: INT,
    to: ["mona@example.test", "omar@example.test"],
    newConversation: true,
    handoff: true,
  },
  followUp: { minutes: 15, message: "هحوّلك لزميل يكمل معاك.", note: "العميل توقف عن الرد" },
};
const ODOO_TOOL = {
  kind: "connector",
  name: "find_course",
  description: "Looks a course up in Odoo by name and returns its real price and next start date.",
  approval: "never",
  connector: "odoo",
  action: "search_records",
  connectionId: INT,
  fixed: {
    model: "product.template",
    fields: ["name", "list_price", "description_sale"],
    searchFields: ["name"],
    limit: 5,
  },
  input: {
    type: "object",
    properties: { query: { type: "string", description: "Words to look for.", minLength: 1 } },
    required: ["query"],
  },
};

/** ADR-120 §2: an AI task that sorts messages and an image card with a house style. */
const CLASSIFY_TOOL = {
  kind: "ai_task",
  name: "classify_message",
  description: "Sorts what the customer wants into one label, so the agent can route or answer the right way.",
  approval: "never",
  task: "classify",
  labels: ["استفسار", "شراء", "شكوى", "أخرى"],
  length: "short",
  instructions: "شكوى تعني مشكلة في التوصيل أو الدفع.",
};
const IMAGE_TOOL = {
  kind: "image",
  name: "make_poster",
  description: "Makes a course poster the customer asked for and shows it in the reply.",
  approval: "always",
  provider: "google",
  size: "1024x1536",
  style: "Flat illustration, brand turquoise and white, Arabic title at the top.",
};

export const PROPOSED = {
  ...SPEC,
  instructions: `${SPEC.instructions}\n- اجعل الردود قصيرة وواضحة.`,
  tools: [
    ...SPEC.tools,
    {
      kind: "http",
      name: "payment_status",
      description: "Checks whether an order's payment went through.",
      approval: "never",
      method: "GET",
      url: "https://api.oasis.example/payments",
      headers: {},
      input: { type: "object", properties: {} },
      timeoutMs: 10000,
    },
  ],
  subagents: [
    ...SPEC.subagents,
    {
      name: "refunds",
      description: "Handles refund requests and explains when the money arrives.",
      instructions: "Check the order and the refund policy in the help center, then explain the steps and timing.",
      tools: ["orders", "payment_status"],
      knowledge: ["help_center"],
    },
  ],
};

const at = (ms: number) => new Date(SHOT_TIME.getTime() - 60_000 + ms).toISOString();
const tokens = { input: 1840, cachedInput: 5200, output: 96, reasoning: 0 };
export const EVENTS = [
  { type: "run_started", at: at(0), turnId: TURN, conversationId: CONV, botId: BOT },
  {
    type: "retrieval",
    at: at(420),
    agent: "main",
    knowledge: "help_center",
    query: "موعد توصيل الطلب",
    hits: 4,
    ms: 380,
  },
  { type: "step_started", at: at(430), stepId: "main:1", agent: "main", model: "gpt-6.1-terra" },
  {
    type: "step_finished",
    at: at(2130),
    stepId: "main:1",
    agent: "main",
    model: "gpt-6.1-terra",
    ms: 1700,
    tokens,
    toolCalls: 1,
  },
  {
    type: "tool_started",
    at: at(2140),
    callId: "c1",
    agent: "main",
    tool: "orders",
    input: '{"where":{"order":"10482"}}',
  },
  {
    type: "tool_finished",
    at: at(2190),
    callId: "c1",
    agent: "main",
    tool: "orders",
    ms: 46,
    ok: true,
    output: '{"rows":[{"order":"10482","status":"shipped","eta":"2-3 days"}]}',
  },
  { type: "step_started", at: at(2200), stepId: "main:2", agent: "main", model: "gpt-6.1-terra" },
  {
    type: "step_finished",
    at: at(3900),
    stepId: "main:2",
    agent: "main",
    model: "gpt-6.1-terra",
    ms: 1700,
    tokens,
    toolCalls: 0,
  },
  {
    type: "message",
    at: at(3910),
    text: "طلبك رقم 10482 خرج للشحن، ويصل خلال يومين إلى ثلاثة أيام عمل.",
  },
  { type: "run_finished", at: at(3920), ms: 3920, status: "completed", tokens },
];

const RUNS = [
  {
    turnId: TURN,
    conversationId: CONV,
    mode: "live",
    startedAt: at(0),
    status: "completed",
    ms: 3920,
    input: "متى يصل طلبي رقم 10482؟",
    tokens: { input: 7040, output: 96 },
    toolCalls: 1,
    errors: 0,
  },
  {
    turnId: "turn_01m9es2j2qzp9vvvrfg07epa06",
    conversationId: CONV,
    mode: "emulator",
    startedAt: at(-600_000),
    status: "waiting_approval",
    ms: 2100,
    input: "سجلني، اسمي مي ورقمي 0100",
    tokens: { input: 3010, output: 40 },
    toolCalls: 0,
    errors: 0,
  },
  {
    turnId: "turn_01m9es2j2qzp9vvvrfg07epa07",
    conversationId: CONV,
    mode: "live",
    startedAt: at(-3_600_000),
    status: "failed",
    ms: 12400,
    input: "What's the ETABS schedule in Riyadh?",
    tokens: { input: 2200, output: 0 },
    toolCalls: 2,
    errors: 2,
  },
];

export const json = (route: Route, status: number, body: unknown) =>
  route.fulfill({
    status,
    contentType: status >= 400 ? "application/problem+json" : "application/json",
    body: JSON.stringify(body),
  });
export const problem = {
  type: "about:blank",
  title: "Something went wrong on our side",
  status: 500,
  code: "internal_error",
  fix: "Try again. If it keeps happening, contact support.",
  requestId: "req_01m9es2j2qzp9vvvrfg07epa08",
};

/** Agent routes on top of the shared mock (session, workspace, switcher). Later routes win in Playwright. */
/**
 * ADR-093: two course pages and a branch page as the agent shows them, from the knowledge base. The
 * third page's picture fails to load, so the shot also shows the title card it falls back to.
 */
export const PAGE_CARDS = [
  {
    title: "دبلومة إدارة المرافق المعتمدة (CFM)",
    subtitle: "12,500 EGP · 2027-01-15",
    imageUrl: "https://academy.example.test/img/facility-management.svg",
    actions: [{ type: "url", label: "academy.example.test", value: "https://academy.example.test/ar/courses/cfm" }],
    source: { kind: "kb_page", documentId: "doc_01m9es2j2qzp9vvvrfg07epa41" },
  },
  {
    title: "Revit Structure للمهندسين الإنشائيين",
    subtitle: "8,900 EGP · 2027-02-01",
    imageUrl: "https://academy.example.test/img/revit-structure.svg",
    actions: [{ type: "url", label: "academy.example.test", value: "https://academy.example.test/ar/courses/revit" }],
    source: { kind: "kb_page", documentId: "doc_01m9es2j2qzp9vvvrfg07epa42" },
  },
  {
    title: "فرع مدينة نصر",
    subtitle: "شارع عباس العقاد، بجوار سيتي ستارز. مفتوح يوميًا من ١٠ صباحًا حتى ١٠ مساءً.",
    imageUrl: "https://academy.example.test/img/missing.jpg",
    actions: [
      { type: "url", label: "academy.example.test", value: "https://academy.example.test/ar/branches/nasr-city" },
    ],
    source: { kind: "kb_page", documentId: "doc_01m9es2j2qzp9vvvrfg07epa43" },
  },
];

/** A flat illustration for a page picture: shapes only, no text, so it reads the same in any locale. */
function pagePicture(hue: "teal" | "amber"): string {
  const [bg, a, b] = hue === "teal" ? ["#0f766e", "#5eead4", "#ccfbf1"] : ["#92400e", "#fcd34d", "#fef3c7"];
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 360"><rect width="640" height="360" fill="${bg}"/><circle cx="520" cy="80" r="140" fill="${a}" opacity="0.35"/><rect x="60" y="150" width="220" height="150" rx="16" fill="${b}"/><rect x="300" y="110" width="140" height="190" rx="16" fill="${a}"/><rect x="460" y="200" width="120" height="100" rx="16" fill="${b}" opacity="0.8"/></svg>`;
}

/** ADR-128 §E: the fixture's POST tool switched to run without approval, as a builder might. */
const lowered = (tool: (typeof SPEC.tools)[number]) =>
  tool.kind === "http" && tool.method === "POST" ? { ...tool, approval: "never" as const } : tool;

/** An MCP server set to run without approval, the second line of the Publish warning. */
const MCP_UNCONFIRMED = {
  kind: "mcp" as const,
  name: "insights_hub",
  description: "أرقام المبيعات والتسويق من Insights Hub.",
  approval: "never" as const,
  url: "https://insights.example.test/mcp",
  headers: {},
  allow: ["insights_read"],
  pinned: [],
  resultChars: 6000,
  timeoutMs: 10_000,
};

export async function mockAgents(
  page: Page,
  state: MockState,
  opts: {
    invalid?: boolean;
    cards?: boolean;
    connectorRun?: "confirmed" | "uncertain";
    connector?: "connected" | "none";
    aiCards?: boolean;
    email?: boolean;
    /** ADR-128 §E: the agent has write tools set to run with nobody confirming. */
    unconfirmed?: boolean;
  } = {},
) {
  await mockApi(page, state === "empty" ? "empty" : state === "loading" || state === "error" ? state : "default");
  // The pages' pictures come from the company's own site; here, from the fixture.
  await page.route("https://academy.example.test/img/**", (route) => {
    const url = route.request().url();
    if (url.includes("missing")) return route.fulfill({ status: 404, body: "" });
    return route.fulfill({
      status: 200,
      contentType: "image/svg+xml",
      body: pagePicture(url.includes("revit") ? "amber" : "teal"),
    });
  });
  await page.route("**/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    const method = route.request().method();
    const agentBase = `/v1/workspaces/${WS}/bots/${BOT}/agent`;
    // The workspace's bots, with the agent these screens open, so the column can name it.
    if (path === `/v1/workspaces/${WS}/bots` && method === "GET")
      return json(route, 200, {
        data: [
          {
            id: BOT,
            name: SPEC.name,
            slug: "support",
            defaultLocale: "ar",
            publishedVersionId: null,
            createdAt: at(-86_400_000),
            updatedAt: at(0),
          },
        ],
        nextCursor: null,
      });
    // The vibe build: agent, knowledge base, sources, then a crawl that is still reading.
    if (path === `/v1/workspaces/${WS}/agents` && method === "POST") return json(route, 201, { botId: BOT, rev: 0 });
    if (path === `/v1/workspaces/${WS}/bots/${BOT}/knowledge-bases` && method === "POST")
      return json(route, 201, { id: "kb_01m9es2j2qzp9vvvrfg07epa31" });
    if (/\/knowledge-bases\/[^/]+\/sources$/.test(path)) {
      if (method === "POST") return json(route, 201, {});
      return json(route, 200, {
        data: [
          {
            id: "kbs_01m9es2j2qzp9vvvrfg07epa32",
            label: "https://oasis.example/",
            kind: "crawl",
            status: "syncing",
            lastSyncedAt: null,
            revision: "1",
            documents: 42,
            ready: 17,
            // p26-2: the pipeline's live counts while the crawl is still walking the site.
            stages: [
              { stage: "fetch", done: 40, running: 2, failed: 1 },
              { stage: "parse", done: 36, running: 1, failed: 0 },
              { stage: "normalise", done: 33, running: 0, failed: 0 },
              { stage: "chunk", done: 30, running: 1, failed: 0 },
              { stage: "embed", done: 21, running: 4, failed: 0 },
              { stage: "index", done: 17, running: 1, failed: 0 },
            ],
          },
        ],
        nextCursor: null,
      });
    }
    // ADR-090: two archived agents, one archived today and one about to be purged.
    if (path === `/v1/workspaces/${WS}/agents/archived`) {
      if (state === "loading") return;
      if (state === "error") return json(route, 500, problem);
      const archived = (botId: string, name: string, appearance: unknown, daysAgo: number) => ({
        botId,
        name,
        appearance,
        archivedAt: at(-daysAgo * 86_400_000),
        purgeAt: at((30 - daysAgo) * 86_400_000),
      });
      return json(route, 200, {
        data:
          state === "empty"
            ? []
            : [
                archived(
                  "bot_01m9es2j2qzp9vvvrfg07epa21",
                  "مساعد الحجوزات · Bookings",
                  { icon: "airplane", color: "trigger" },
                  0,
                ),
                archived("bot_01m9es2j2qzp9vvvrfg07epa22", "Old FAQ bot", null, 28),
              ],
      });
    }
    if (/\/bots\/[^/]+\/(archive|restore)$/.test(path) && method === "POST") return json(route, 200, {});
    if (path === `/v1/workspaces/${WS}/agents/activity`) {
      if (state === "loading") return;
      const days = Array.from({ length: 14 }, (_, i) => at(-(13 - i) * 86_400_000).slice(0, 10));
      return json(route, 200, {
        days,
        data:
          state === "empty"
            ? []
            : [
                {
                  botId: BOT,
                  messages: [21, 30, 26, 41, 38, 22, 19, 28, 34, 25, 47, 52, 39, 31],
                  errors: [0, 1, 0, 0, 2, 0, 0, 0, 0, 1, 0, 0, 0, 0],
                },
              ],
      });
    }
    if (path === `/v1/workspaces/${WS}/audit-log`) {
      if (state === "loading") return;
      const entry = (id: string, ms: number, action: string, target: string | null, meta = {}) => ({
        id,
        at: at(ms),
        actor: { type: "user", id: "usr_01m7a256m0a13warwhczsjhx02" },
        action,
        target: target ? { type: "bot", id: target } : null,
        meta,
        ip: null,
      });
      return json(route, 200, {
        data:
          state === "empty"
            ? []
            : [
                entry("aud_01m9es2j2qzp9vvvrfg07epa01", -7_200_000, "bot.published", BOT, { number: 4 }),
                entry("aud_01m9es2j2qzp9vvvrfg07epa02", -86_400_000, "secret.written", null),
                entry(
                  "aud_01m9es2j2qzp9vvvrfg07epa03",
                  -86_400_000 * 3,
                  "bot.created",
                  "bot_01m9es2j2qzp9vvvrfg07epa10",
                ),
                entry("aud_01m9es2j2qzp9vvvrfg07epa04", -86_400_000 * 5, "invitation.created", null),
              ],
        nextCursor: null,
      });
    }
    if (path === `/v1/workspaces/${WS}/agents`) {
      if (state === "loading") return;
      if (state === "error") return json(route, 500, problem);
      return json(route, 200, {
        data:
          state === "empty"
            ? []
            : [
                {
                  botId: BOT,
                  name: SPEC.name,
                  summary: SPEC.summary,
                  appearance: SPEC.appearance,
                  model: "gpt-6.1-terra",
                  knowledge: 1,
                  tools: 3,
                  subagents: 1,
                  publishedVersionId: "ver_01m9es2j2qzp9vvvrfg07epa09",
                  updatedAt: at(-7_200_000),
                },
                {
                  botId: "bot_01m9es2j2qzp9vvvrfg07epa10",
                  name: "HR assistant · مساعد الموارد البشرية",
                  summary: "Answers leave, payroll and policy questions from the handbook.",
                  appearance: { icon: "briefcase", color: "human" },
                  model: "claude-sonnet-5-5",
                  knowledge: 2,
                  tools: 0,
                  subagents: 0,
                  publishedVersionId: null,
                  updatedAt: at(-86_400_000 * 3),
                },
              ],
      });
    }
    if (path === `/v1/workspaces/${WS}/integrations` && method === "GET")
      return json(route, 200, {
        data: opts.email ? [MAILBOX] : opts.connector === "connected" ? [ODOO_CONNECTION] : [],
        nextCursor: null,
        outboundAddress: null,
      });
    if (path === agentBase && method === "GET") {
      if (state === "loading") return;
      if (state === "error") return json(route, 500, problem);
      const spec = opts.unconfirmed
        ? { ...SPEC, tools: [...SPEC.tools.map(lowered), MCP_UNCONFIRMED] }
        : opts.email
          ? { ...SPEC, ...EMAIL_SPEC, tools: [...SPEC.tools, ...EMAIL_SPEC.tools] }
          : opts.aiCards
            ? { ...SPEC, tools: [...SPEC.tools, CLASSIFY_TOOL, IMAGE_TOOL] }
            : opts.connector
              ? { ...SPEC, tools: [...SPEC.tools, ODOO_TOOL] }
              : opts.invalid
                ? { ...SPEC }
                : SPEC;
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        headers: { etag: '"7"' },
        body: JSON.stringify({ botId: BOT, rev: 7, spec, updatedAt: at(0), publishedVersionId: null, issues: [] }),
      });
    }
    if (path === agentBase && method === "PUT")
      return json(route, 200, { botId: BOT, rev: 8, spec: SPEC, updatedAt: at(0) });
    // The Architect proposes a refunds specialist, a payments tool and shorter replies.
    if (path === `${agentBase}/architect` && method === "POST")
      return json(route, 200, { rev: 8, spec: PROPOSED, updatedAt: at(0), notes: "" });
    if (path === `${agentBase}/runs`) {
      if (opts.connectorRun && state === "loading") return;
      if (opts.connectorRun && state === "error") return json(route, 500, problem);
      return json(route, 200, { data: state === "empty" ? [] : RUNS, nextBefore: null });
    }
    if (path.startsWith(`${agentBase}/runs/`)) {
      return json(route, 200, {
        turnId: TURN,
        conversationId: CONV,
        events: opts.connectorRun
          ? EVENTS.map((event) => {
              if (event.type === "tool_started")
                return { ...event, tool: "append_lead", input: '{"values":["اختبار"]}' };
              if (event.type !== "tool_finished") return event;
              const append = {
                ...event,
                tool: "append_lead",
                connectionName: "مبيعات Google Sheets 2026 · حساب الاختبار",
              };
              if (opts.connectorRun === "confirmed") return { ...append, output: '{"range":"Leads!A2:A2","rows":1}' };
              return {
                ...append,
                ok: false,
                output: "",
                error: {
                  code: "connector_write_uncertain",
                  title: "The provider write could not be confirmed",
                  fix: "Verify the result at the provider before retrying.",
                },
              };
            })
          : EVENTS,
        messages: [
          {
            id: "msg_01m9es2j2qzp9vvvrfg07epa11",
            direction: "in",
            payload: { type: "text", text: "متى يصل طلبي رقم 10482؟" },
            turnId: TURN,
            createdAt: at(0),
          },
          {
            id: "msg_01m9es2j2qzp9vvvrfg07epa12",
            direction: "out",
            payload: { type: "text", text: EVENTS[8]?.text },
            turnId: TURN,
            createdAt: at(3910),
          },
        ],
      });
    }
    if (path.endsWith("/agent/test/x/events") || /\/agent\/test\/[^/]+\/events$/.test(path)) {
      const frames = EVENTS.map((event) => `event: agent\ndata: ${JSON.stringify({ turnId: TURN, event })}\n\n`).join(
        "",
      );
      return route.fulfill({ status: 200, contentType: "text/event-stream", body: frames });
    }
    if (path.endsWith("/models")) {
      return json(route, 200, {
        data: [
          {
            id: "gpt-6.1-terra",
            provider: "openai",
            kind: "chat",
            contextWindow: 400000,
            capabilities: { vision: true, caching: true, structuredOutput: true },
            autonomy: "supported",
            prices: null,
            tier: "standard",
            available: true,
            inPlan: true,
            keySet: true,
          },
          {
            id: "claude-sonnet-5-5",
            provider: "anthropic",
            kind: "chat",
            contextWindow: 200000,
            capabilities: { vision: true, caching: true, structuredOutput: true },
            autonomy: "supported",
            prices: null,
            tier: "standard",
            available: true,
            inPlan: true,
            keySet: true,
          },
          {
            id: "text-embedding-3-large",
            provider: "openai",
            kind: "embedding",
            contextWindow: 8191,
            capabilities: { vision: false, caching: false, structuredOutput: false },
            autonomy: "unsupported",
            prices: null,
            tier: "standard",
            available: true,
            inPlan: true,
            keySet: true,
          },
        ],
      });
    }
    if (path.endsWith("/knowledge-bases")) return json(route, 200, { data: [], nextCursor: null });
    if (path.endsWith("/tables"))
      return json(route, 200, {
        data: [
          {
            id: TBL,
            name: "prices",
            columns: [
              { id: "col_aaaaaaaaaa", name: "code", type: "text", required: true, unique: true, searchable: true },
            ],
            revision: "1",
          },
        ],
        nextCursor: null,
      });
    if (path.includes("/emulator/conversations/") && method === "POST") {
      const sse = [
        {
          type: "message.created",
          text: "طلبك رقم 10482 خرج للشحن، ويصل خلال يومين إلى ثلاثة أيام عمل.",
        },
      ];
      const envelope = {
        id: "evt_01m9es2j2qzp9vvvrfg07epa13",
        apiVersion: "2026-11-01",
        createdAt: at(3910),
        connectionId: "conn_01m9es2j2qzp9vvvrfg07epa14",
        botId: BOT,
        conversation: { id: CONV, externalId: "test-1" },
        user: { id: "eu_01m9es2j2qzp9vvvrfg07epa15", externalId: "builder" },
        turnId: TURN,
      };
      if (opts.cards) {
        // ADR-093: the answer streams, its cards arrive whole on a delta, then both are stored.
        const key = `${TURN}:main:1`;
        const text =
          "أنسب برنامج لهدفك هو **دبلومة إدارة المرافق المعتمدة (CFM)**: ثمانية أسابيع أونلاين ومباشر، وتؤهلك لاختبار الشهادة الدولية.\n\nلو شغلك في التصميم الإنشائي، كورس Revit Structure يكمّلها كويس. وتقدر تحضر في فرع مدينة نصر.";
        const created = (id: string, seq: number, payload: unknown) =>
          `event: message.created\ndata: ${JSON.stringify({ ...envelope, id: `evt_01m9es2j2qzp9vvvrfg07ep${id}`, seq, type: "message.created", data: { message: { id: `msg_01m9es2j2qzp9vvvrfg07ep${id}`, conversationId: CONV, seq, direction: "out", payload, citations: [], turnId: TURN, createdAt: at(3910) } } })}\n\n`;
        const cardsBody = [
          `event: message.delta\ndata: ${JSON.stringify({ ...envelope, ephemeral: true, type: "message.delta", data: { key, index: 0, text: text.slice(0, 80), cards: PAGE_CARDS } })}\n\n`,
          created("b51", 2, { type: "text", text, format: "markdown" }),
          created("b52", 3, { type: "carousel", items: PAGE_CARDS }),
          `event: turn.completed\ndata: ${JSON.stringify({ ...envelope, id: "evt_01m9es2j2qzp9vvvrfg07epb53", seq: 4, type: "turn.completed", data: { status: "completed", messageCount: 2, durationMs: 2840 } })}\n\n`,
        ].join("");
        return route.fulfill({ status: 200, contentType: "text/event-stream", body: cardsBody });
      }
      const body = [
        `event: message.created\ndata: ${JSON.stringify({ ...envelope, seq: 2, type: "message.created", data: { message: { id: "msg_01m9es2j2qzp9vvvrfg07epa12", conversationId: CONV, seq: 2, direction: "out", payload: { type: "text", text: sse[0]?.text, format: "markdown" }, citations: [], turnId: TURN, createdAt: at(3910) } } })}\n\n`,
        `event: turn.completed\ndata: ${JSON.stringify({ ...envelope, id: "evt_01m9es2j2qzp9vvvrfg07epa16", seq: 3, type: "turn.completed", data: { status: "completed", messageCount: 1, durationMs: 3920 } })}\n\n`,
      ].join("");
      return route.fulfill({ status: 200, contentType: "text/event-stream", body });
    }
    return route.fallback();
  });
}
