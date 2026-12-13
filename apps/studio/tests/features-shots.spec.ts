import { mkdirSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import { BOT, mockAgents, SHOT_TIME, SHOTS_DIR, SIZES, WS } from "./agents-fixtures";
import {
  AGENT_FILE,
  type FeatureState,
  mockAgentSettings,
  mockAudit,
  mockConversations,
  mockKnowledgeFiles,
  mockSecurityOn,
  mockUsage,
  mockVersions,
} from "./features-fixtures";
import { mockApi } from "./mock-api";
import { say } from "./say";
import { THEMES } from "./screens";
import { readyForShot } from "./settle";

/**
 * The screens of p32-4 (ADR-099) for the screenshot review (design system §8): every backend
 * feature that had no Studio screen. Light and dark at both desktop sizes, with empty, loading and
 * error where the screen loads data, and `rtl` (the Arabic interface over Arabic data).
 *
 * The agent itself always loads (`mockAgents` default); the state applies to the feature's own data.
 */

type ShotState = FeatureState | "rtl";

interface Shot {
  screen: string;
  route: string;
  states: ShotState[];
  mock: (page: Page, state: FeatureState) => Promise<void>;
  prepare?: (page: Page, state: ShotState) => Promise<void>;
}

const openVersion = (label: RegExp) => async (page: Page, state: ShotState) => {
  if (state === "default" || state === "rtl") {
    await page.getByRole("button", { name: label }).click();
    const panel = page.getByRole("complementary", { name: /^(Version|الإصدار)$/ });
    await expect(panel.getByRole("listitem").first()).toBeVisible();
  }
};

const SHOTS: Shot[] = [
  {
    // The history with the live version open: what it changed against version 2.
    screen: "agent-versions",
    route: `/w/${WS}/b/${BOT}/versions`,
    states: ["default", "empty", "loading", "error", "rtl"],
    mock: mockVersions,
    prepare: async (page, state) => {
      await openVersion(/عروض رمضان/)(page, state);
      if (state === "error")
        await expect(page.getByText("Something went wrong on our side")).toBeVisible({ timeout: 10_000 });
    },
  },
  {
    // Keyboard: a version row's button holds the focus ring.
    screen: "agent-versions-focus",
    route: `/w/${WS}/b/${BOT}/versions`,
    states: ["default"],
    mock: mockVersions,
    prepare: async (page) => {
      await page.getByRole("button", { name: /Shorter replies/ }).focus();
      await page.keyboard.press("Shift+Tab");
      await page.keyboard.press("Tab");
    },
  },
  {
    // Roll back asks first and says what moves and what stays.
    screen: "agent-versions-rollback",
    route: `/w/${WS}/b/${BOT}/versions`,
    states: ["default", "rtl"],
    mock: mockVersions,
    prepare: async (page) => {
      await openVersion(/Shorter replies/)(page, "default");
      await page.getByRole("button", { name: /Roll back to this version|الرجوع إلى هذا الإصدار/ }).click();
      await expect(page.getByRole("dialog")).toBeVisible();
    },
  },
  {
    // After a restore: the panel says the draft has it and links to Build.
    screen: "agent-versions-restored",
    route: `/w/${WS}/b/${BOT}/versions`,
    states: ["default"],
    mock: mockVersions,
    prepare: async (page) => {
      await openVersion(/Shorter replies/)(page, "default");
      await page.getByRole("button", { name: "Restore into draft" }).click();
      await page.getByRole("dialog").getByRole("button", { name: "Restore" }).click();
      await expect(page.getByText("Version 2 is in your draft.", { exact: false })).toBeVisible();
    },
  },
  {
    // Live threads with one open: the transcript in both directions, with a run link under each answer.
    screen: "agent-conversations",
    route: `/w/${WS}/b/${BOT}/runs`,
    states: ["default", "empty", "loading", "error", "rtl"],
    mock: mockConversations,
    prepare: async (page, state) => {
      if (state === "default" || state === "rtl") {
        await page.getByRole("button", { name: /مي عبد الله/ }).click();
        await expect(page.getByText("متى يصل طلبي رقم 10482؟", { exact: false })).toBeVisible();
      }
      if (state === "error")
        await expect(page.getByText("Something went wrong on our side")).toBeVisible({ timeout: 10_000 });
    },
  },
  {
    // A search with no match says how to get the list back.
    screen: "agent-conversations-no-match",
    route: `/w/${WS}/b/${BOT}/runs`,
    states: ["default", "rtl"],
    mock: mockConversations,
    prepare: async (page) => {
      await page.getByRole("searchbox").fill("لا يوجد");
      await expect(page.getByText(/Nothing matches|لا نتائج مطابقة/)).toBeVisible();
    },
  },
  {
    // "Open run" moves the panel to that answer's timeline, with a way back to the transcript.
    screen: "agent-conversations-run",
    route: `/w/${WS}/b/${BOT}/runs`,
    states: ["default", "rtl"],
    mock: mockConversations,
    prepare: async (page) => {
      await page.getByRole("button", { name: /مي عبد الله/ }).click();
      await page
        .getByRole("button", { name: /Open run|فتح التشغيل/ })
        .first()
        .click();
      await expect(page.getByRole("button", { name: /Back to the conversation|العودة إلى المحادثة/ })).toBeVisible();
    },
  },
  {
    // The secrets its tools read, test and live, with one no longer used; export and import beside.
    screen: "agent-settings",
    route: `/w/${WS}/b/${BOT}/settings`,
    states: ["default", "empty", "loading", "error", "rtl"],
    mock: mockAgentSettings,
    prepare: async (page, state) => {
      if (state === "error")
        await expect(page.getByText("Something went wrong on our side")).toBeVisible({ timeout: 10_000 });
    },
  },
  {
    // Setting a value: write-only, with what happens to it said once.
    screen: "agent-settings-secret",
    route: `/w/${WS}/b/${BOT}/settings`,
    states: ["default", "rtl"],
    mock: mockAgentSettings,
    prepare: async (page) => {
      await page
        .getByRole("button", { name: /^(Set value|ضبط القيمة)$/ })
        .first()
        .click();
      await expect(page.getByRole("dialog")).toBeVisible();
    },
  },
  {
    // An export file chosen for import: what it is, and what stays behind.
    screen: "agent-settings-import",
    route: `/w/${WS}/b/${BOT}/settings`,
    states: ["default", "rtl"],
    mock: mockAgentSettings,
    prepare: async (page) => {
      await page.getByLabel(/Choose a file|اختر ملفًا/).setInputFiles({
        name: "customer-service.wakeel.json",
        mimeType: "application/json",
        buffer: Buffer.from(JSON.stringify(AGENT_FILE)),
      });
      await expect(page.getByRole("button", { name: /Import as a new agent|استيراد كوكيل جديد/ })).toBeVisible();
    },
  },
  {
    // Settings → Audit log: who did what, in words, with the action's name under it.
    screen: "settings-audit",
    route: `/w/${WS}/settings/audit`,
    states: ["default", "empty", "loading", "error", "rtl"],
    mock: mockAudit,
    prepare: async (page, state) => {
      if (state === "error")
        await expect(page.getByText("Something went wrong on our side")).toBeVisible({ timeout: 10_000 });
    },
  },
  {
    // Filtered to one person and one kind of change that has no entries: how to see more.
    screen: "settings-audit-filtered",
    route: `/w/${WS}/settings/audit`,
    states: ["default", "rtl"],
    mock: mockAudit,
    prepare: async (page) => {
      await page.getByLabel(/Kind of change|نوع التغيير/).selectOption("keys");
      await page.getByLabel(/^(Person|الشخص)/).selectOption({ index: 2 });
      await page.waitForLoadState("networkidle");
    },
  },
  {
    // Usage over 30 days: live conversations, live and test tokens, the daily line and each agent.
    screen: "usage",
    route: `/w/${WS}/usage`,
    states: ["default", "empty", "loading", "error", "rtl"],
    mock: mockUsage,
    prepare: async (page, state) => {
      if (state === "error")
        await expect(page.getByText("Something went wrong on our side")).toBeVisible({ timeout: 10_000 });
    },
  },
  {
    // Account security with two-step on: turn it off, and sign out other devices.
    screen: "account-security-on",
    route: "/account/security",
    states: ["default", "rtl"],
    mock: mockSecurityOn,
  },
  {
    // An uploaded file's card offers its original for download; a website's does not.
    screen: "knowledge-file-download",
    route: `/w/${WS}/b/${BOT}/knowledge/kb_01m9es2j2qzp9vvvrfg07epa02`,
    states: ["default", "rtl"],
    mock: mockKnowledgeFiles,
    prepare: async (page) => {
      await expect(
        page.getByRole("button", {
          name: new RegExp(`^${(await say(page, "knowledge.source.download", { label: "" })).trim()} `),
        }),
      ).toBeVisible();
    },
  },
  {
    // Agency → Team: each client a person can open, with its role and a way to take it away.
    screen: "agency-team-access",
    route: `/w/${WS}/agency`,
    states: ["default", "rtl"],
    // The shared workspace mock serves the agency; it wins over the agent mock registered first.
    mock: (page) => mockApi(page, "default"),
    prepare: async (page) => {
      await page.getByRole("button", { name: await say(page, "agency.tab.team") }).click();
      await expect(
        page.getByRole("button", {
          name: new RegExp(`^${(await say(page, "agency.team.removeAccessOf", { name: "Sara", client: "" })).trim()}`),
        }),
      ).toBeVisible();
    },
  },
  {
    // Removing it asks once and says what stays.
    screen: "agency-revoke-access",
    route: `/w/${WS}/agency`,
    states: ["default"],
    mock: (page) => mockApi(page, "default"),
    prepare: async (page) => {
      await page.getByRole("button", { name: await say(page, "agency.tab.team") }).click();
      await page
        .getByRole("button", {
          name: new RegExp(`^${(await say(page, "agency.team.removeAccessOf", { name: "Sara", client: "" })).trim()}`),
        })
        .click();
      await expect(page.getByRole("dialog", { name: "Remove access to a client" })).toBeVisible();
    },
  },
];

const only = process.env["REVIEW_SCREEN"];

for (const shot of SHOTS.filter((s) => !only || s.screen.startsWith(only))) {
  for (const theme of THEMES) {
    for (const [width, height] of SIZES) {
      for (const state of shot.states) {
        const name = `${state}-${theme}-${width}`;
        test(`${shot.screen} ${name}`, async ({ page }) => {
          await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
          await page.addInitScript((t) => localStorage.setItem("wakeel-studio-theme", t), theme);
          if (state === "rtl") await page.addInitScript(() => localStorage.setItem("wakeel-studio-locale", "ar"));
          await page.setViewportSize({ width, height });
          await mockAgents(page, "default");
          await shot.mock(page, state === "rtl" ? "default" : state);
          await page.clock.setFixedTime(SHOT_TIME);
          await page.goto(shot.route);
          if (state !== "loading") await page.waitForLoadState("networkidle");
          // Loading never settles the network; wait for the frame and the agent's name instead.
          else await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
          await page.evaluate(() => document.fonts.ready);
          await shot.prepare?.(page, state);
          mkdirSync(`${SHOTS_DIR}/${shot.screen}`, { recursive: true });
          await readyForShot(page);
          await page.screenshot({ path: `${SHOTS_DIR}/${shot.screen}/${name}.png` });
          await expect(page).toHaveScreenshot(`${shot.screen}/${name}.png`);
        });
      }
    }
  }
}
