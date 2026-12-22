import { mkdirSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import { BOT, json, mockAgents, SHOT_TIME, SHOTS_DIR, SIZES, SPEC, WS } from "./agents-fixtures";
import type { MockState } from "./mock-api";
import { say } from "./say";
import { THEMES } from "./screens";

/**
 * Studio v2 agent screens (ADR-079 §3, ADR-086) for the screenshot review (design system §8): agents
 * home, Create, Build, Test with a live run and an approval, and Runs. Each in light and dark, at both
 * desktop sizes, plus empty, loading and error where the screen loads data. Arabic and mixed text is
 * the default data, so every shot is also an RTL content check; Build also has a mirrored Arabic
 * interface state.
 *
 * Writes apps/studio/.shots/<screen>/<state>-<theme>-<width>.png and compares with the baselines.
 */

/** The mock api's states, plus `focus`: default data with the shot's element focused from the keyboard. */
type ShotState = MockState | "focus";

interface Shot {
  screen: string;
  route: string;
  states: ShotState[];
  prepare?: (page: Page, state: ShotState) => Promise<void>;
  /** The test chat's answer comes with page cards (ADR-093). */
  cards?: boolean;
  connectorRun?: boolean;
  connector?: "connected" | "none";
  aiCards?: boolean;
  email?: boolean;
  unconfirmed?: boolean;
}

/** Reloads the page with the quota answering this subscription phase (ADR-098 §4). */
async function withStanding(page: Page, phase: "suspended" | "grace"): Promise<void> {
  await page.route("**/v1/workspaces/*/quota", (route) =>
    json(route, 200, {
      planKey: "agency",
      enforced: true,
      period: "2026-12",
      limits: { agents: null, workspaces: 10, members: 25, turnsPerMonth: 50000, storageBytes: 26843545600 },
      used: { agents: 2, members: 4, storageBytes: 1048576, turnsPerMonth: 1240 },
      standing: {
        phase,
        periodEnd: "2026-12-01T00:00:00.000Z",
        graceEndsAt: "2026-12-15T00:00:00.000Z",
      },
    }),
  );
  await page.reload();
  await page.waitForLoadState("networkidle");
  await expect(page.getByRole(phase === "suspended" ? "alert" : "status").first()).toBeVisible();
}

/**
 * ADR-109: the agent with an MCP server (Insights Hub). Two tools pinned, one of them since changed
 * on the server, and one the server no longer lists; the server's list adds one more.
 */
const HASH = (c: string) => c.repeat(64);
const MCP_PIN = (name: string, description: string, hash: string) => ({
  name,
  description,
  inputSchema: { type: "object", properties: { period: { type: "string", description: "الفترة" } } },
  hash,
});
const MCP_TOOL = {
  kind: "mcp",
  name: "insights",
  description: "أرقام التسويق والمبيعات من لوحة المؤشرات (Insights Hub).",
  approval: "never",
  url: "https://insights.example.com/mcp",
  headers: { Authorization: { secret: "INSIGHTS_TOKEN" } },
  allow: ["insights_read", "insights_campaigns", "insights_old_report"],
  pinned: [
    MCP_PIN("insights_read", "Reads one surface of the hub for a period.", HASH("a")),
    // A slow report the builder let wait two minutes (ADR-109 §1).
    {
      ...MCP_PIN("insights_campaigns", "الحملات الجارية والأفضل والأسوأ لفترة محددة، مع الإنفاق والعائد.", HASH("b")),
      timeoutMs: 120_000,
    },
    MCP_PIN("insights_old_report", "The old monthly report.", HASH("c")),
  ],
  resultChars: 6000,
  timeoutMs: 10000,
};
const MCP_LISTED = {
  server: { name: "insights-hub", version: "2.1.0" },
  tools: [
    MCP_PIN("insights_read", "Reads one surface of the hub for a period, with totals per platform.", HASH("d")),
    MCP_PIN("insights_campaigns", "الحملات الجارية والأفضل والأسوأ لفترة محددة، مع الإنفاق والعائد.", HASH("b")),
    MCP_PIN("insights_list_surfaces", "Lists the surfaces this person may read.", HASH("e")),
    MCP_PIN("insights_refresh_data", "يحدّث بيانات اللوحة من المصادر الآن. يستغرق دقائق.", HASH("f")),
  ],
};

/**
 * Waits until `target` has stopped moving: selecting a part pans the canvas to it, and a shot taken
 * mid-pan differs from run to run. Two animation frames apart, the box must be the same.
 */
async function settled(page: Page, target: ReturnType<Page["locator"]>): Promise<void> {
  // Fit the canvas to the room it has now (the inspector is open), so it ends in one place every run.
  await page.getByRole("button", { name: await say(page, "build.fit"), exact: true }).click();
  await expect
    .poll(async () => {
      const before = await target.boundingBox();
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      return JSON.stringify(before) === JSON.stringify(await target.boundingBox());
    })
    .toBe(true);
}

/** Opens the Publish dialog from the agent's top bar and returns it. */
async function openPublish(page: Page) {
  await page
    .getByRole("button", { name: await say(page, "build.actions.publish"), exact: true })
    .first()
    .click();
  const dialog = page.getByRole("dialog", { name: await say(page, "build.publish.title") });
  await expect(dialog).toBeVisible();
  return dialog;
}

/** Opens Build on the agent with the MCP server, its inspector open, the server answering `answer`. */
async function openMcp(page: Page, answer: "list" | "pending" | "error"): Promise<void> {
  const spec = { ...SPEC, tools: [...SPEC.tools, MCP_TOOL], limits: { ...SPEC.limits, turnSeconds: 240 } };
  await page.route(`**/v1/workspaces/${WS}/bots/${BOT}/agent`, (route) =>
    route.request().method() === "GET"
      ? json(route, 200, {
          botId: BOT,
          rev: 1,
          spec,
          updatedAt: SHOT_TIME.toISOString(),
          publishedVersionId: null,
          issues: [],
        })
      : route.fallback(),
  );
  await page.route(`**/v1/workspaces/${WS}/bots/${BOT}/agent/mcp/tools`, (route) => {
    if (answer === "pending") return; // Left unanswered: the inspector stays loading.
    return answer === "list"
      ? json(route, 200, MCP_LISTED)
      : json(route, 502, {
          type: "about:blank",
          title: "The MCP server at insights.example.com failed: it answered 401: check the headers and their secrets",
          status: 502,
          code: "agent_mcp_failed",
          fix: "Check the server's address and headers in the agent's MCP tool, then load its tools again.",
          requestId: "req_01m9es2j2qzp9vvvrfg07epa09",
        });
  });
  await page.reload();
  await page.waitForLoadState("networkidle");
  const node = page.getByText("insights", { exact: true }).first();
  await node.click();
  await page.getByRole("button", { name: await say(page, "inspector.mcp.load") }).click();
  await settled(page, node);
}

/** Opens the agent's Conversation tab at one of the team's settings (ADR-130). */
async function openTeam(page: Page, title: "inspector.alerts.title" | "inspector.followUp.title"): Promise<void> {
  await page.getByText(SPEC.name, { exact: true }).last().click();
  // In Arabic the test dock has a tab of the same name; the inspector's comes later.
  await page
    .getByRole("tab", { name: /^(Conversation|المحادثة)$/ })
    .last()
    .click();
  const section = page.getByRole("heading", { name: await say(page, title) });
  await expect(section).toBeVisible();
  // Clear of the sticky tabs above.
  await section.evaluate((el) => el.closest("section")?.scrollIntoView({ block: "center" }));
}

const SHOTS: Shot[] = [
  {
    // ADR-078 §3: two-step verification for a Google account, off and then mid-setup with the QR.
    screen: "account-security",
    route: "/account/security",
    states: ["default", "rtl"],
  },
  {
    screen: "account-security-qr",
    route: "/account/security",
    states: ["default", "rtl"],
    prepare: async (page) => {
      await page.getByRole("button", { name: /Set up two-step verification|إعداد التحقق بخطوتين/ }).click();
      await expect(page.getByRole("img", { name: /QR/ })).toBeVisible();
    },
  },
  {
    // ADR-092: the workspace dashboard; the rtl state mirrors the frame, the notch and the chart.
    screen: "agents-home",
    route: `/w/${WS}`,
    states: ["default", "empty", "loading", "error", "rtl"],
    prepare: async (page, state) => {
      // Wait for the dashboard's data-loading skeleton after the route's code-loading skeleton.
      if (state === "loading") await expect(page.getByRole("heading", { level: 1, name: /^Good / })).toBeVisible();
      // A 500 is retried twice before it is shown; shoot the problem, not the skeleton.
      if (state === "error")
        await expect(page.getByText("Something went wrong on our side")).toBeVisible({ timeout: 10_000 });
    },
  },
  {
    // ADR-098 §4: a suspended workspace says so on its home, with who to contact.
    screen: "agents-home-suspended",
    route: `/w/${WS}`,
    states: ["default", "rtl"],
    prepare: (page) => withStanding(page, "suspended"),
  },
  {
    // ADR-098 §4: in the grace weeks after a period ends, a warning with the date agents stop.
    screen: "agents-home-grace",
    route: `/w/${WS}`,
    states: ["default", "rtl"],
    prepare: (page) => withStanding(page, "grace"),
  },
  {
    // ADR-090: archived agents with Restore and Delete permanently, and the empty shelf.
    screen: "agents-archived",
    route: `/w/${WS}`,
    states: ["default", "empty", "error"],
    prepare: async (page, state) => {
      await page.getByRole("radio", { name: /^Archived/ }).click();
      await page.waitForLoadState("networkidle");
      // A 500 is retried twice before it is shown; shoot the problem, not the skeleton.
      if (state === "error")
        await expect(page.getByText("Something went wrong on our side")).toBeVisible({ timeout: 10_000 });
    },
  },
  {
    // The card's ⋯ menu → Archive agent: what stops, what is kept, how long it can come back.
    screen: "agent-archive-dialog",
    route: `/w/${WS}`,
    states: ["default", "rtl"],
    prepare: async (page) => {
      await page.getByRole("button", { name: await say(page, "agentsHome.moreFor", { name: SPEC.name }) }).click();
      await page.getByRole("menuitem", { name: await say(page, "agentsHome.menu.archive") }).click();
      await expect(page.getByRole("dialog", { name: await say(page, "agentsHome.archive.title") })).toBeVisible();
    },
  },
  {
    // Delete permanently asks for the agent's name; half of it typed keeps the button off.
    screen: "agent-delete-dialog",
    route: `/w/${WS}`,
    states: ["default"],
    prepare: async (page) => {
      await page.getByRole("radio", { name: /^Archived/ }).click();
      await page
        .getByRole("button", { name: /^Delete .* permanently$/ })
        .first()
        .click();
      await page.getByLabel("Type the agent's name to confirm").fill("مساعد الحجوزات");
      await expect(page.getByRole("dialog", { name: "Delete agent permanently" })).toBeVisible();
    },
  },
  {
    screen: "agent-create",
    route: `/w/${WS}/new-agent`,
    states: ["default", "rtl"],
    prepare: async (page, state) => {
      if (state === "rtl")
        await page
          .getByLabel(await say(page, "agentsHome.create.purpose"))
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
    states: ["default", "rtl"],
    // p26-2: while the crawl walks the site, the running step shows pages found so far, every
    // stage's live count, and "Write the agent now".
    prepare: async (page) => {
      await page.getByPlaceholder(await say(page, "agentsHome.create.websitePlaceholder")).fill("oasis.example");
      await page.getByRole("button", { name: await say(page, "agentsHome.create.submit") }).click();
      await expect(
        page.getByText(await say(page, "agentsHome.build.website.crawling", { count: 42, read: 17 })),
      ).toBeVisible();
      await expect(page.getByRole("button", { name: await say(page, "agentsHome.build.proceed") })).toBeVisible();
    },
  },
  {
    screen: "agent-build",
    route: `/w/${WS}/b/${BOT}`,
    states: ["default", "loading", "error", "rtl"],
    // Shoot the loading state once its skeleton is drawn, not the blank page before it.
    prepare: async (page, state) => {
      if (state === "loading") await expect(page.getByRole("status", { name: "Loading the agent" })).toBeVisible();
    },
  },
  {
    screen: "agent-build-add",
    route: `/w/${WS}/b/${BOT}`,
    states: ["default"],
    // ADR-089: the canvas strip's + opens the components panel (closed at 1280), on Tools here.
    prepare: async (page) => {
      await page.getByRole("button", { name: "Add component", exact: true }).click();
      await expect(page.getByText("Human handoff")).toBeVisible();
      await page.getByRole("group", { name: "Kind" }).getByRole("button", { name: "Tools" }).click();
    },
  },
  {
    screen: "agent-build-architect",
    route: `/w/${WS}/b/${BOT}`,
    states: ["default"],
    prepare: async (page) => {
      if ((await page.getByRole("tab", { name: "Architect" }).count()) === 0)
        await page.getByRole("button", { name: "Add component", exact: true }).click();
      await page.getByRole("tab", { name: "Architect" }).click();
      await page.getByRole("textbox", { name: "Ask AI for a change" }).fill("أضف متخصصًا للاسترداد واجعل الردود أقصر");
      // The Architect's Send comes before the test dock's.
      await page.getByRole("button", { name: "Send" }).first().click();
      await expect(page.getByText("Proposed changes to your agent")).toBeVisible();
      await page.getByRole("button", { name: "Leave out payment_status" }).click();
    },
  },
  {
    screen: "agent-build-tool",
    route: `/w/${WS}/b/${BOT}`,
    states: ["default", "rtl"],
    prepare: async (page) => {
      await page.getByText("open_ticket", { exact: true }).first().click();
    },
  },
  {
    // ADR-128 step 2: the customer confirms; the question they see is the builder's.
    screen: "agent-build-tool-confirm",
    route: `/w/${WS}/b/${BOT}`,
    states: ["default", "rtl"],
    prepare: async (page) => {
      await page.getByText("open_ticket", { exact: true }).first().click();
      await page.getByLabel(/^(Before it runs|قبل التشغيل)$/).selectOption("confirm");
      const question = page.getByLabel(/^(Question the customer sees|السؤال الذي يراه العميل)$/);
      await question.fill("أفتح لك تذكرة دعم بهذه التفاصيل؟");
      await question.blur();
      await page.getByText(/^(Shown above the details|يظهر فوق التفاصيل)/).scrollIntoViewIfNeeded();
    },
  },
  {
    // ADR-120: an Odoo card in the inspector: its account, action and pinned values.
    screen: "agent-build-connector",
    route: `/w/${WS}/b/${BOT}`,
    states: ["default", "rtl"],
    connector: "connected",
    prepare: async (page) => {
      await page.getByText("find_course", { exact: true }).first().click();
      await expect(page.getByText("Odoo · Academy").first()).toBeAttached();
      await page.getByRole("combobox", { name: /^(Action|الإجراء)$/ }).scrollIntoViewIfNeeded();
    },
  },
  {
    // ADR-130 §2: the e-mail file card, its mailbox and who it may write to.
    screen: "agent-build-email",
    route: `/w/${WS}/b/${BOT}`,
    states: ["default", "rtl"],
    email: true,
    prepare: async (page) => {
      await page.getByText("email_document", { exact: true }).first().click();
      const section = page.getByRole("heading", { name: /^(App action|إجراء التطبيق)$/ });
      await expect(section).toBeVisible();
      await section.evaluate((el) => el.scrollIntoView({ block: "start" }));
    },
  },
  {
    // ADR-130 §3: the team's alerts, on the agent's Conversation tab.
    screen: "agent-build-alerts",
    route: `/w/${WS}/b/${BOT}`,
    states: ["default", "rtl"],
    email: true,
    prepare: (page) => openTeam(page, "inspector.alerts.title"),
  },
  {
    // ADR-130 §4: what happens when the customer goes quiet.
    screen: "agent-build-follow-up",
    route: `/w/${WS}/b/${BOT}`,
    states: ["default", "rtl"],
    email: true,
    prepare: (page) => openTeam(page, "inspector.followUp.title"),
  },
  {
    // ADR-120 §2: an AI task card that classifies into the builder's labels.
    screen: "agent-build-ai-task",
    route: `/w/${WS}/b/${BOT}`,
    states: ["default", "rtl"],
    aiCards: true,
    prepare: async (page) => {
      await page.getByText("classify_message", { exact: true }).first().click();
      const section = page.getByRole("heading", { name: /^(AI task|مهمة ذكاء اصطناعي)$/ });
      await expect(section).toBeVisible();
      await section.evaluate((el) => el.scrollIntoView({ block: "start" }));
    },
  },
  {
    // ADR-120 §2: an image card on Google with a portrait shape and a house style.
    screen: "agent-build-image",
    route: `/w/${WS}/b/${BOT}`,
    states: ["default", "rtl"],
    aiCards: true,
    prepare: async (page) => {
      await page.getByText("make_poster", { exact: true }).first().click();
      const section = page.getByRole("heading", { name: /^(Image|صورة)$/ });
      await expect(section).toBeVisible();
      await section.evaluate((el) => el.scrollIntoView({ block: "start" }));
    },
  },
  {
    // ADR-120 §1a: no Odoo account yet, so the card offers Connect in place.
    screen: "agent-build-connector-none",
    route: `/w/${WS}/b/${BOT}`,
    states: ["default", "rtl"],
    connector: "none",
    prepare: async (page) => {
      await page.getByText("find_course", { exact: true }).first().click();
      const section = page.getByRole("heading", { name: /^(App action|إجراء التطبيق)$/ });
      await expect(section).toBeVisible();
      await section.evaluate((el) => el.scrollIntoView({ block: "start" }));
    },
  },
  {
    // ADR-107 §2: the HTTP tool's headers, one from a secret and one forwarding the signed-in
    // user's credential with a prefix.
    screen: "agent-build-tool-headers",
    route: `/w/${WS}/b/${BOT}`,
    states: ["default", "rtl"],
    prepare: async (page) => {
      await page.getByText("open_ticket", { exact: true }).first().click();
      const source = page.getByRole("combobox", { name: await say(page, "inspector.http.source") }).last();
      await source.scrollIntoViewIfNeeded();
      await expect(source).toHaveValue("credential");
    },
  },
  {
    // ADR-109: an MCP server's tools after Load tools: a changed pin, a new tool, a removed one.
    screen: "agent-build-mcp",
    route: `/w/${WS}/b/${BOT}`,
    states: ["default", "rtl"],
    prepare: async (page) => {
      await openMcp(page, "list");
      await expect(page.getByText("insights_list_surfaces", { exact: true })).toBeVisible();
    },
  },
  {
    // ADR-109 loading: the server has not answered yet.
    screen: "agent-build-mcp-loading",
    route: `/w/${WS}/b/${BOT}`,
    states: ["default"],
    prepare: async (page) => {
      await openMcp(page, "pending");
      await expect(page.getByRole("status", { name: await say(page, "inspector.mcp.loading") })).toBeVisible();
    },
  },
  {
    // ADR-109 error: the server refused the credentials; the problem's title and fix, the pins kept.
    screen: "agent-build-mcp-error",
    route: `/w/${WS}/b/${BOT}`,
    states: ["default", "rtl"],
    prepare: async (page) => {
      await openMcp(page, "error");
      await expect(page.getByRole("alert")).toBeVisible();
    },
  },
  {
    // ADR-109 empty: a server just added from the components panel, nothing loaded or ticked yet.
    screen: "agent-build-mcp-new",
    route: `/w/${WS}/b/${BOT}`,
    states: ["default", "rtl"],
    prepare: async (page) => {
      const choice = page.getByText(await say(page, "inspector.add.mcp.label"), { exact: true });
      // The components panel is open at 1440 and closed at 1280 (ADR-089).
      if (!(await choice.isVisible()))
        await page.getByRole("button", { name: await say(page, "build.panel.addComponent"), exact: true }).click();
      await choice.click();
      const empty = page.getByText(await say(page, "inspector.mcp.empty"));
      await expect(empty).toBeVisible();
      // The shot is about the empty tool list, below the server's fields.
      await empty.scrollIntoViewIfNeeded();
      await settled(page, page.getByText("mcp_server", { exact: true }).first());
    },
  },
  {
    // ADR-089: the test dock after one message, with the run's steps in the trace column and the
    // graph lighting the parts that worked.
    screen: "agent-build-run",
    route: `/w/${WS}/b/${BOT}`,
    states: ["default", "rtl"],
    prepare: async (page) => {
      await page
        .getByRole("textbox", { name: await say(page, "build.test.messageLabel") })
        .fill("متى يصل طلبي رقم 10482؟");
      await page.keyboard.press("Enter");
      await expect(page.getByText("ويصل خلال يومين").first()).toBeVisible();
      await page.waitForLoadState("networkidle");
      await expect(
        page
          .getByRole("complementary", { name: await say(page, "build.dock.trace") })
          .getByRole("listitem")
          .first(),
      ).toBeVisible();
    },
  },
  {
    // ADR-089 empty state: a new agent with no parts yet, on the canvas and in the Tools tab.
    screen: "agent-build-new",
    route: `/w/${WS}/b/${BOT}`,
    states: ["default"],
    prepare: async (page) => {
      const bare = { ...SPEC, tools: [], knowledge: [], subagents: [] };
      await page.route(`**/v1/workspaces/${WS}/bots/${BOT}/agent`, (route) =>
        route.request().method() === "GET"
          ? json(route, 200, {
              botId: BOT,
              rev: 1,
              spec: bare,
              updatedAt: SHOT_TIME.toISOString(),
              publishedVersionId: null,
              issues: [],
            })
          : route.fallback(),
      );
      await page.reload();
      await page.waitForLoadState("networkidle");
      await page.getByRole("tab", { name: "Tools" }).click();
      await expect(page.getByText("No tools yet", { exact: true })).toBeVisible();
    },
  },
  {
    // ADR-089: the canvas's Tools tab lists the same parts as the graph.
    screen: "agent-build-tools",
    route: `/w/${WS}/b/${BOT}`,
    states: ["default"],
    prepare: async (page) => {
      await page.getByRole("tab", { name: "Tools" }).click();
      await expect(page.getByText("Every tool the agent can call.")).toBeVisible();
    },
  },
  {
    // ADR-089 / ADR-088: the Model list shows only the plan's models, with their provider's mark.
    screen: "agent-build-model",
    route: `/w/${WS}/b/${BOT}`,
    states: ["default"],
    prepare: async (page) => {
      await page.getByRole("button", { name: /^Model:/ }).click();
      await expect(page.getByRole("listbox", { name: "Models in your plan" })).toBeVisible();
    },
  },
  {
    screen: "agent-test",
    route: `/w/${WS}/b/${BOT}/test`,
    states: ["default"],
    prepare: async (page) => {
      await page
        .getByRole("textbox", { name: await say(page, "build.test.messageLabel") })
        .fill("متى يصل طلبي رقم 10482؟");
      await page.keyboard.press("Enter");
      await expect(page.getByText("ويصل خلال يومين").first()).toBeVisible();
      // The stored run is fetched after the reply to reconcile the timeline and the graph's lit parts;
      // shoot once that has landed and the graph's viewport has stopped moving.
      await page.waitForLoadState("networkidle");
      await expect(page.getByText(await say(page, "build.test.runOf", { n: 1, total: 1 }))).toBeVisible();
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
    // Publish with every write tool approved: the dialog as it was, no warning (ADR-128 §E).
    screen: "agent-publish",
    route: `/w/${WS}/b/${BOT}`,
    states: ["default"],
    prepare: async (page) => {
      await openPublish(page);
      await expect(page.getByRole("checkbox")).toHaveCount(0);
    },
  },
  {
    // ADR-128 §E: write tools nobody confirms are listed, and Publish waits for the tick.
    screen: "agent-publish-unconfirmed",
    route: `/w/${WS}/b/${BOT}`,
    states: ["default", "rtl", "focus"],
    unconfirmed: true,
    prepare: async (page, state) => {
      const dialog = await openPublish(page);
      const publish = dialog.getByRole("button", { name: await say(page, "build.actions.publish"), exact: true });
      await expect(publish).toBeDisabled();
      if (state === "focus") {
        const tick = dialog.getByRole("checkbox", { name: await say(page, "build.publish.unconfirmed.accept") });
        await tick.focus();
        await page.keyboard.press("Space");
        await expect(tick).toBeChecked();
        await expect(publish).toBeEnabled();
      }
    },
  },
  {
    // ADR-093: an Arabic answer with three page cards under it; the third picture fails and leaves
    // a title card. The rtl state mirrors the interface as choosing Arabic does.
    screen: "agent-test-cards",
    route: `/w/${WS}/b/${BOT}/test`,
    states: ["default", "focus", "rtl"],
    cards: true,
    prepare: async (page, state) => {
      await page
        .getByRole("textbox", { name: await say(page, "build.test.messageLabel") })
        .fill("عايز كورس إدارة مرافق معتمد");
      await page.keyboard.press("Enter");
      await expect(page.getByRole("link", { name: /دبلومة إدارة المرافق المعتمدة/ })).toBeVisible();
      await page.waitForLoadState("networkidle");
      await expect(page.getByText(await say(page, "build.test.runOf", { n: 1, total: 1 }))).toBeVisible();
      // Both pictures have loaded and the failed one has left its frame.
      await expect
        .poll(() =>
          page
            .locator('a[href^="https://academy.example.test"] img')
            .evaluateAll((imgs) =>
              imgs.map((i) => (i as HTMLImageElement).complete && (i as HTMLImageElement).naturalWidth > 0),
            ),
        )
        .toEqual([true, true]);
      // The keyboard reaches the first card: its focus ring must show.
      if (state === "focus") {
        await page.getByRole("textbox", { name: await say(page, "build.test.messageLabel") }).focus();
        await page.keyboard.press("Shift+Tab");
        await page.getByRole("link", { name: /دبلومة إدارة المرافق المعتمدة/ }).focus();
      }
    },
  },
  {
    screen: "agent-runs",
    route: `/w/${WS}/b/${BOT}/runs?view=runs`,
    states: ["default", "empty"],
    prepare: async (page, state) => {
      if (state === "default") await page.getByText("متى يصل طلبي رقم 10482؟").first().click();
    },
  },
  {
    screen: "connector-run",
    route: `/w/${WS}/b/${BOT}/runs?view=runs`,
    states: ["default", "empty", "loading", "error", "rtl", "focus"],
    connectorRun: true,
    prepare: async (page, state) => {
      if (state !== "default" && state !== "rtl" && state !== "focus") return;
      await page.getByText("متى يصل طلبي رقم 10482؟").first().click();
      const connection = page.getByText("مبيعات Google Sheets 2026 · حساب الاختبار");
      await expect(connection).toBeVisible();
      await expect(connection).toHaveAttribute("dir", "auto");
      if (state === "default") return;
      await expect(
        page.getByText(
          state === "rtl" ? "تعذّر تأكيد عملية الكتابة لدى المزوّد" : "The provider write could not be confirmed",
        ),
      ).toBeVisible();
      if (state === "focus") {
        const row = page.getByRole("button", { name: /append_lead/ });
        await row.focus();
        await page.keyboard.press("Enter");
        await expect(row).toHaveAttribute("aria-expanded", "false");
        await page.keyboard.press("Enter");
        await expect(row).toHaveAttribute("aria-expanded", "true");
      }
    },
  },
];

for (const shot of SHOTS) {
  if (process.env["REVIEW_SCREEN"] && !shot.screen.startsWith(process.env["REVIEW_SCREEN"])) continue;
  for (const theme of THEMES) {
    for (const [width, height] of SIZES) {
      for (const state of shot.states) {
        const name = `${state}-${theme}-${width}`;
        test(`${shot.screen} ${name}`, async ({ page }) => {
          await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
          // Light is the Studio's standard; a dark shot pins dark the way a person's choice does.
          await page.addInitScript((t) => localStorage.setItem("wakeel-studio-theme", t), theme);
          // The rtl state mirrors the whole interface the way choosing Arabic does (ADR-086 review).
          if (state === "rtl") await page.addInitScript(() => localStorage.setItem("wakeel-studio-locale", "ar"));
          await page.setViewportSize({ width, height });
          await mockAgents(page, state === "rtl" || state === "focus" ? "default" : state, {
            cards: shot.cards ?? false,
            ...(shot.connectorRun ? { connectorRun: state === "default" ? "confirmed" : "uncertain" } : {}),
            ...(shot.connector ? { connector: shot.connector } : {}),
            ...(shot.aiCards ? { aiCards: true } : {}),
            ...(shot.email ? { email: true } : {}),
            ...(shot.unconfirmed ? { unconfirmed: true } : {}),
          });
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
