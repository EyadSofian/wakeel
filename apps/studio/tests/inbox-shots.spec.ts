import { mkdirSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import { mockAgents, SHOT_TIME, SHOTS_DIR, SIZES, WS } from "./agents-fixtures";
import { attach, mockInboxFiles } from "./inbox-files-fixtures";
import { type InboxState, mockInbox, OPEN_THREAD } from "./inbox-fixtures";
import { say } from "./say";
import { THEMES } from "./screens";

const openTemplates = (page: Page) => page.getByRole("button", { name: /^(Send a template|إرسال قالب)$/ }).click();

/**
 * The inbox screens (ADR-112 to 114) for the screenshot review (design system §8): the list with a
 * conversation open, contacts and channels, light and dark at both desktop sizes, with empty,
 * loading, error and `rtl` (the Arabic interface over Arabic data).
 */
type ShotState = InboxState | "rtl";

const SHOTS: {
  screen: string;
  route: string;
  states: ShotState[];
  prepare?: (page: Page, state: ShotState) => Promise<void>;
  /** Mocks beyond the inbox's own: files and templates (ADR-133). */
  files?: { thread?: object };
}[] = [
  {
    screen: "inbox",
    route: `/w/${WS}/inbox`,
    states: ["default", "empty", "loading", "error", "rtl"],
    prepare: async (page, state) => {
      if (state === "error")
        await expect(page.getByText("Something went wrong on our side")).toBeVisible({ timeout: 10_000 });
    },
  },
  {
    // One conversation open: customer, agent, person, a private note, system lines, a failed and a possibly-delivered send.
    screen: "inbox-thread",
    route: `/w/${WS}/inbox?thread=${OPEN_THREAD}`,
    states: ["default", "rtl"],
    prepare: async (page) => {
      await expect(page.getByRole("log")).toContainText("ORD-2026-45123");
    },
  },
  {
    // A picture, a voice note, a document, and files that are late, failed or too large; two being attached.
    screen: "inbox-files",
    route: `/w/${WS}/inbox?thread=${OPEN_THREAD}`,
    states: ["default", "rtl"],
    files: {},
    prepare: async (page) => {
      await attach(page, "عرض السعر.pdf", "setup.exe");
      await expect(page.locator(".wk-attached__item[data-failed]")).toBeVisible();
      await expect(page.locator(".wk-attached .animate-spin")).toHaveCount(0);
      await expect(page.locator("img.wk-file__picture")).toBeVisible();
    },
  },
  {
    // WhatsApp's 24 hours are over: the way on is a template.
    screen: "inbox-closed",
    route: `/w/${WS}/inbox?thread=${OPEN_THREAD}`,
    states: ["default", "rtl"],
    files: { thread: { windowState: "closed" } },
    prepare: async (page) => {
      await expect(page.locator("img.wk-file__picture")).toBeVisible();
    },
  },
  {
    screen: "inbox-templates",
    route: `/w/${WS}/inbox?thread=${OPEN_THREAD}`,
    states: ["default", "empty", "loading", "error", "rtl"],
    files: { thread: { windowState: "closed" } },
    prepare: async (page, state) => {
      await openTemplates(page);
      if (state === "error") await expect(page.getByRole("dialog").getByRole("alert")).toBeVisible({ timeout: 10_000 });
    },
  },
  {
    screen: "inbox-template-fill",
    route: `/w/${WS}/inbox?thread=${OPEN_THREAD}`,
    states: ["default", "rtl"],
    files: { thread: { windowState: "closed" } },
    prepare: async (page) => {
      await openTemplates(page);
      await page.getByRole("button", { name: /order_update/ }).click();
      await page.getByRole("dialog").getByRole("textbox").first().fill("مي");
    },
  },
  {
    screen: "inbox-assign",
    route: `/w/${WS}/inbox?thread=${OPEN_THREAD}`,
    states: ["default", "rtl"],
    files: {},
    prepare: async (page) => {
      await page
        .getByRole("button", { name: await say(page, "inbox.action.more") })
        .last()
        .click();
      await page.getByRole("menuitem", { name: /Assign to a teammate|إسناد إلى زميل/ }).click();
      await expect(page.getByRole("dialog")).toBeVisible();
    },
  },
  {
    screen: "channels-templates",
    route: `/w/${WS}/channels`,
    states: ["default", "empty", "rtl"],
    files: {},
    prepare: async (page) => {
      await page.locator(".wk-tile", { hasText: "خط المبيعات" }).getByRole("button").first().click();
      await page.getByRole("menuitem", { name: /WhatsApp templates|قوالب واتساب/ }).click();
      await expect(page.getByRole("dialog")).toBeVisible();
    },
  },
  { screen: "contacts", route: `/w/${WS}/contacts`, states: ["default", "empty", "loading", "error", "rtl"] },
  { screen: "channels", route: `/w/${WS}/channels`, states: ["default", "empty", "loading", "error", "rtl"] },
  {
    screen: "channels-create",
    route: `/w/${WS}/channels`,
    states: ["default", "rtl"],
    prepare: async (page) => {
      await page
        .getByRole("region", { name: /Connect a channel|اربط قناة/ })
        .getByRole("button", { name: /Website chat|محادثة الموقع/ })
        .click();
      await expect(page.getByRole("dialog")).toBeVisible();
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
          const data = state === "rtl" ? "default" : state;
          // With files, the state under review is the template list's; the inbox around it is whole.
          await mockInbox(page, shot.files ? "default" : data);
          if (shot.files) await mockInboxFiles(page, { templates: data, ...shot.files });
          await page.clock.setFixedTime(SHOT_TIME);
          await page.goto(shot.route);
          if (state !== "loading" || shot.files) await page.waitForLoadState("networkidle");
          else await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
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
