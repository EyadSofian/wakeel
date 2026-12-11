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
  name: "مساعد مبيعات الكورسات",
  summary: "يرد على العملاء عن الكورسات الهندسية ويرشح الأنسب ويحوّل للمبيعات.",
  appearance: { icon: "graduation-cap", color: "logic" },
  language: "auto",
  instructions:
    "أنت مساعد مبيعات لأكاديمية تدريب هندسي في مصر والسعودية.\n\n## دورك\nترد على أسئلة العملاء عن الكورسات (Revit, AutoCAD, ETABS) والأسعار والمواعيد، وتساعدهم يختاروا الكورس الأنسب.\n\n## القواعد\n- لا تذكر سعرًا أو موعدًا إلا من قاعدة المعرفة أو جدول الأسعار.\n- لو العميل عايز يسجل، استخدم أداة التسجيل بعد موافقة الفريق.",
  greeting: "أهلاً بيك! أقدر أساعدك تختار الكورس المناسب؟",
  model: { id: "gpt-6.1-terra", fallbacks: ["claude-sonnet-5-5"], reasoning: "low" },
  knowledge: [
    {
      kbId: KB,
      name: "courses",
      description: "Course outlines, prices and dates, in Arabic and English.",
      topK: 6,
      autoRetrieve: true,
    },
  ],
  tools: [
    {
      kind: "table",
      name: "course_prices",
      description: "Prices of every course per country (EGP, SAR, AED).",
      approval: "never",
      tableId: TBL,
      access: "read",
    },
    {
      kind: "http",
      name: "create_lead",
      description: "Registers an interested customer in the CRM so sales can call them.",
      approval: "always",
      method: "POST",
      url: "https://crm.example.com/api/leads",
      headers: { Authorization: { secret: "CRM_TOKEN" } },
      input: {
        type: "object",
        properties: {
          name: { type: "string", description: "Full name" },
          phone: { type: "string", description: "Mobile number" },
        },
        required: ["name", "phone"],
      },
      timeoutMs: 10000,
    },
    {
      kind: "handoff",
      name: "talk_to_human",
      description: "Passes the chat to a sales person when the customer asks for one.",
      approval: "never",
    },
  ],
  subagents: [
    {
      name: "course_advisor",
      description: "Compares courses and recommends one for the customer's goal, level and budget.",
      instructions:
        "Compare the courses the main agent names and recommend one, with reasons from the knowledge base and prices from the table.",
      tools: ["course_prices"],
      knowledge: ["courses"],
    },
  ],
  limits: { modelCalls: 12, toolCalls: 24, turnSeconds: 120 },
  starters: ["عندكم كورس Revit؟", "سعر AutoCAD في السعودية كام؟", "أبدأ بأنهي كورس؟"],
  tests: [],
};

const at = (ms: number) => new Date(SHOT_TIME.getTime() - 60_000 + ms).toISOString();
const tokens = { input: 1840, cachedInput: 5200, output: 96, reasoning: 0 };
export const EVENTS = [
  { type: "run_started", at: at(0), turnId: TURN, conversationId: CONV, botId: BOT },
  { type: "retrieval", at: at(420), agent: "main", knowledge: "courses", query: "سعر Revit في مصر", hits: 4, ms: 380 },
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
    tool: "course_prices",
    input: '{"where":{"code":"REV-101"}}',
  },
  {
    type: "tool_finished",
    at: at(2190),
    callId: "c1",
    agent: "main",
    tool: "course_prices",
    ms: 46,
    ok: true,
    output: '{"rows":[{"code":"REV-101","priceEG":4500,"priceSA":950}]}',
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
    text: "كورس Revit Architecture سعره 4,500 جنيه في مصر، ومدته 40 ساعة على 5 أسابيع.",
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
    input: "سعر كورس Revit في مصر كام؟",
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
            label: "https://engosoft.example/",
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
            payload: { type: "text", text: "سعر كورس Revit في مصر كام؟" },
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
          text: "كورس Revit Architecture سعره 4,500 جنيه في مصر، ومدته 40 ساعة على 5 أسابيع.",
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
          .fill(
            "بوت خدمة عملاء لأكاديمية تدريب هندسي، يرد على أسئلة الكورسات والأسعار بالعامية المصرية، ويحوّل للمبيعات لو العميل عايز يسجل.",
          );
    },
  },
  {
    // A workspace without model keys is told before anything is created (Create stays disabled).
    // The shared mock's workspace default is claude-sonnet-5-5, so that is the model without a key.
    screen: "agent-create-no-keys",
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
              keySet: false,
            },
          ],
        }),
      );
      await page.reload();
      await expect(page.getByText("Add a model key first")).toBeVisible();
    },
  },
  {
    // The live build after "Build my agent": the crawl is reading the site.
    screen: "agent-vibe-building",
    route: `/w/${WS}/new-agent`,
    states: ["default"],
    prepare: async (page) => {
      await page.getByPlaceholder("yourcompany.com").fill("engosoft.example");
      await page.getByRole("button", { name: "Build my agent" }).click();
      await expect(page.getByText("17 pages read of 42 found")).toBeVisible();
    },
  },
  { screen: "agent-build", route: `/w/${WS}/b/${BOT}`, states: ["default", "loading", "error"] },
  {
    screen: "agent-build-tool",
    route: `/w/${WS}/b/${BOT}`,
    states: ["default"],
    prepare: async (page) => {
      await page.getByText("create_lead", { exact: true }).first().click();
    },
  },
  {
    screen: "agent-test",
    route: `/w/${WS}/b/${BOT}/test`,
    states: ["default"],
    prepare: async (page) => {
      await page.getByRole("textbox", { name: "Message the agent" }).fill("سعر كورس Revit في مصر كام؟");
      await page.keyboard.press("Enter");
      await expect(page.getByText("ومدته 40 ساعة").first()).toBeVisible();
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
      if (state === "default") await page.getByText("سعر كورس Revit في مصر كام؟").first().click();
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
