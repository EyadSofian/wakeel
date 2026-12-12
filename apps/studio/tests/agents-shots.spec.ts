import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, type Page, type Route, test } from "@playwright/test";
import { type MockState, mockApi, WS } from "./mock-api";
import { THEMES } from "./screens";

/**
 * Studio v2 agent screens (ADR-079 §3) for the screenshot review (design system §8): agents home,
 * Create, Build, Test with a live run and an approval, and Runs. Each in light and dark, at both
 * desktop sizes, plus empty, loading and error where the screen loads data. Arabic and mixed text is
 * the default data, so every shot is also an RTL content check.
 *
 * Writes apps/studio/.shots/<screen>/<state>-<theme>-<width>.png and compares with the baselines.
 */

const SHOTS_DIR = fileURLToPath(new URL("../.shots", import.meta.url));
const SHOT_TIME = new Date("2026-12-10T10:00:00.000Z");
const BOT = "bot_01m9es2j2qzp9vvvrfg07epa01";
const KB = "kb_01m9es2j2qzp9vvvrfg07epa02";
const TURN = "turn_01m9es2j2qzp9vvvrfg07epa03";
const CONV = "conv_01m9es2j2qzp9vvvrfg07epa04";
const TBL = "tbl_01m9es2j2qzp9vvvrfg07epa05";
const SIZES: [number, number][] = [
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
      headers: { Authorization: { secret: "HELPDESK_TOKEN" } },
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

const json = (route: Route, status: number, body: unknown) =>
  route.fulfill({
    status,
    contentType: status >= 400 ? "application/problem+json" : "application/json",
    body: JSON.stringify(body),
  });
const problem = {
  type: "about:blank",
  title: "Something went wrong on our side",
  status: 500,
  code: "internal_error",
  fix: "Try again. If it keeps happening, contact support.",
  requestId: "req_01m9es2j2qzp9vvvrfg07epa08",
};

/** Agent routes on top of the shared mock (session, workspace, switcher). Later routes win in Playwright. */
async function mockAgents(page: Page, state: MockState, opts: { invalid?: boolean } = {}) {
  await mockApi(page, state === "empty" ? "empty" : state === "loading" || state === "error" ? state : "default");
  await page.route("**/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    const method = route.request().method();
    const agentBase = `/v1/workspaces/${WS}/bots/${BOT}/agent`;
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
            stages: [],
          },
        ],
        nextCursor: null,
      });
    }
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
    if (path === agentBase && method === "GET") {
      if (state === "loading") return;
      if (state === "error") return json(route, 500, problem);
      const spec = opts.invalid ? { ...SPEC } : SPEC;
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
    if (path === `${agentBase}/runs`)
      return json(route, 200, { data: state === "empty" ? [] : RUNS, nextBefore: null });
    if (path.startsWith(`${agentBase}/runs/`)) {
      return json(route, 200, {
        turnId: TURN,
        conversationId: CONV,
        events: EVENTS,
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
      const body = [
        `event: message.created\ndata: ${JSON.stringify({ ...envelope, seq: 2, type: "message.created", data: { message: { id: "msg_01m9es2j2qzp9vvvrfg07epa12", conversationId: CONV, seq: 2, direction: "out", payload: { type: "text", text: sse[0]?.text, format: "markdown" }, citations: [], turnId: TURN, createdAt: at(3910) } } })}\n\n`,
        `event: turn.completed\ndata: ${JSON.stringify({ ...envelope, id: "evt_01m9es2j2qzp9vvvrfg07epa16", seq: 3, type: "turn.completed", data: { status: "completed", messageCount: 1, durationMs: 3920 } })}\n\n`,
      ].join("");
      return route.fulfill({ status: 200, contentType: "text/event-stream", body });
    }
    return route.fallback();
  });
}

interface Shot {
  screen: string;
  route: string;
  states: MockState[];
  prepare?: (page: Page, state: MockState) => Promise<void>;
}

const SHOTS: Shot[] = [
  { screen: "agents-home", route: `/w/${WS}`, states: ["default", "empty", "loading", "error"] },
  {
    screen: "agent-create",
    route: `/w/${WS}/new-agent`,
    states: ["default", "rtl"],
    prepare: async (page, state) => {
      if (state === "rtl")
        await page
          .getByLabel("What should it do?")
          .fill("مساعد خدمة عملاء لمتجر إلكتروني، يجيب عن أسئلة الطلبات والشحن والاسترجاع، ويحوّل إلى موظف عند الحاجة.");
    },
  },
  {
    // When the platform cannot serve the models, Create says so before anything is created and
    // stays disabled (ADR-088): an operator problem, never a key for the builder to add. The shared
    // mock's workspace default is claude-sonnet-5-5, so that is the model that is down.
    screen: "agent-create-models-down",
    route: `/w/${WS}/new-agent`,
    states: ["default"],
    prepare: async (page) => {
      await page.route("**/v1/workspaces/*/models", (route) =>
        json(route, 200, {
          data: [
            {
              id: "claude-sonnet-5-5",
              provider: "anthropic",
              kind: "chat",
              contextWindow: 400000,
              capabilities: { vision: true, caching: true, structuredOutput: true },
              autonomy: "supported",
              prices: null,
              tier: "standard",
              available: false,
              inPlan: true,
              keySet: false,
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
              available: false,
              inPlan: true,
              keySet: false,
            },
          ],
        }),
      );
      await page.reload();
      await expect(page.getByText("Models are not available right now")).toBeVisible();
    },
  },
  {
    // The live build after "Build my agent": the crawl is reading the site.
    screen: "agent-vibe-building",
    route: `/w/${WS}/new-agent`,
    states: ["default"],
    prepare: async (page) => {
      await page.getByPlaceholder("yourcompany.com").fill("oasis.example");
      await page.getByRole("button", { name: "Build my agent" }).click();
      await expect(page.getByText("17 pages read of 42 found")).toBeVisible();
    },
  },
  { screen: "agent-build", route: `/w/${WS}/b/${BOT}`, states: ["default", "loading", "error"] },
  {
    screen: "agent-build-add",
    route: `/w/${WS}/b/${BOT}`,
    states: ["default"],
    prepare: async (page) => {
      await page.getByRole("button", { name: "Add component" }).last().click();
      await expect(page.getByRole("dialog", { name: "Add component" })).toBeVisible();
      await expect(page.getByText("Human handoff")).toBeVisible();
    },
  },
  {
    screen: "agent-build-architect",
    route: `/w/${WS}/b/${BOT}`,
    states: ["default"],
    prepare: async (page) => {
      await page.getByRole("textbox", { name: "Ask AI for a change" }).fill("أضف متخصصًا للاسترداد واجعل الردود أقصر");
      await page.getByRole("button", { name: "Send" }).click();
      await expect(page.getByText("Proposed changes to your agent")).toBeVisible();
      await page.getByRole("button", { name: "Leave out payment_status" }).click();
    },
  },
  {
    screen: "agent-build-tool",
    route: `/w/${WS}/b/${BOT}`,
    states: ["default"],
    prepare: async (page) => {
      await page.getByText("open_ticket", { exact: true }).first().click();
    },
  },
  {
    screen: "agent-test",
    route: `/w/${WS}/b/${BOT}/test`,
    states: ["default"],
    prepare: async (page) => {
      await page.getByRole("textbox", { name: "Message the agent" }).fill("متى يصل طلبي رقم 10482؟");
      await page.keyboard.press("Enter");
      await expect(page.getByText("ويصل خلال يومين").first()).toBeVisible();
      // The stored run is fetched after the reply to reconcile the timeline and the graph's lit parts;
      // shoot once that has landed and the graph's viewport has stopped moving.
      await page.waitForLoadState("networkidle");
      await expect(page.getByText("Run 1 of 1")).toBeVisible();
      // React Flow keeps nodes hidden until it has measured them.
      for (const node of await page.locator(".react-flow__node").all()) await expect(node).toBeVisible();
      const viewport = page.locator(".react-flow__viewport").first();
      let last = "";
      let steady = 0;
      await expect
        .poll(
          async () => {
            const now = (await viewport.getAttribute("style")) ?? "";
            steady = now === last ? steady + 1 : 0;
            last = now;
            return steady;
          },
          { intervals: [250] },
        )
        .toBeGreaterThanOrEqual(3);
    },
  },
  { screen: "agent-test-empty", route: `/w/${WS}/b/${BOT}/test`, states: ["default"] },
  {
    screen: "agent-runs",
    route: `/w/${WS}/b/${BOT}/runs`,
    states: ["default", "empty"],
    prepare: async (page, state) => {
      if (state === "default") await page.getByText("متى يصل طلبي رقم 10482؟").first().click();
    },
  },
];

for (const shot of SHOTS) {
  for (const theme of THEMES) {
    for (const [width, height] of SIZES) {
      for (const state of shot.states) {
        const name = `${state}-${theme}-${width}`;
        test(`${shot.screen} ${name}`, async ({ page }) => {
          await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
          // Light is the Studio's standard; a dark shot pins dark the way a person's choice does.
          await page.addInitScript((t) => localStorage.setItem("wakeel-studio-theme", t), theme);
          await page.setViewportSize({ width, height });
          await mockAgents(page, state);
          await page.clock.setFixedTime(SHOT_TIME);
          await page.goto(shot.route);
          if (state !== "loading") await page.waitForLoadState("networkidle");
          await page.evaluate(() => document.fonts.ready);
          await shot.prepare?.(page, state);
          mkdirSync(`${SHOTS_DIR}/${shot.screen}`, { recursive: true });
          await page.screenshot({ path: `${SHOTS_DIR}/${shot.screen}/${name}.png` });
          await expect(page).toHaveScreenshot(`${shot.screen}/${name}.png`);
        });
      }
    }
  }
}
