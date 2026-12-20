import { mkdirSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import { BOT, mockAgents, SHOT_TIME, SHOTS_DIR, SIZES, WS } from "./agents-fixtures";
import { THEMES } from "./screens";
import { mockWebChat, type WebChatState } from "./web-chat-fixtures";

/**
 * Agent → Web chat (ADR-124 §3, ADR-125) for the screenshot review (design system §8): Identity with
 * the live preview, Appearance in dark, Popups with one popup open, Deploy, and the AI's proposals, light and dark at
 * both desktop sizes, with empty, loading, error and `rtl` (the Arabic interface over Arabic data).
 */
type ShotState = WebChatState | "rtl";

const ROUTE = `/w/${WS}/b/${BOT}/web-chat`;
const previewSettled = async (page: Page) => {
  await expect(page.getByText(/Shows on this page|يظهر في هذه الصفحة/)).toBeVisible({ timeout: 10_000 });
};

const SHOTS: { screen: string; states: ShotState[]; prepare?: (page: Page, state: ShotState) => Promise<void> }[] = [
  {
    screen: "web-chat",
    states: ["default", "empty", "loading", "error", "rtl"],
    prepare: async (page, state) => {
      if (state === "default" || state === "rtl") await previewSettled(page);
      if (state === "error") await expect(page.getByText("Something went wrong on our side")).toBeVisible();
    },
  },
  {
    screen: "web-chat-popups",
    states: ["default", "rtl"],
    prepare: async (page) => {
      await page.getByRole("link", { name: /^(Popups|النوافذ المنبثقة)$/ }).click();
      await page.getByRole("button", { name: /محتار في/ }).click();
      await previewSettled(page);
    },
  },
  {
    // The keyboard focus ring, on the popup list's first row.
    screen: "web-chat-focus",
    states: ["default"],
    prepare: async (page) => {
      await page.getByRole("link", { name: /^Popups$/ }).click();
      await page.getByRole("button", { name: "Add popup" }).focus();
      await page.keyboard.press("Tab");
      await previewSettled(page);
    },
  },
  {
    screen: "web-chat-chat",
    states: ["default", "rtl"],
    prepare: async (page) => {
      await page.getByRole("button", { name: /^(Chat|الدردشة)$/ }).click();
      await previewSettled(page);
    },
  },
  {
    screen: "web-chat-appearance",
    states: ["default", "rtl"],
    prepare: async (page) => {
      await page.getByRole("link", { name: /^(Appearance|المظهر)$/ }).click();
      await page.getByRole("button", { name: /^(Dark|داكن)$/ }).click();
      await page.getByRole("button", { name: /^(Chat|الدردشة)$/ }).click();
      await previewSettled(page);
    },
  },
  {
    screen: "web-chat-install",
    states: ["default", "rtl"],
    prepare: async (page) => {
      await page.getByRole("link", { name: /^(Deploy|النشر على موقعك)$/ }).click();
      await expect(page.getByRole("heading", { name: /Signed-in visitors|الزوار المسجلون/ })).toBeVisible();
    },
  },
  {
    // ADR-129: no allowed websites, so the Deploy page says no website can open it yet.
    screen: "web-chat-install-closed",
    states: ["noOrigin", "rtl"],
    prepare: async (page) => {
      await page.getByRole("link", { name: /^(Deploy|النشر على موقعك)$/ }).click();
      const warning = page.getByText(/^(No website can open this chat yet|لا يمكن لأي موقع فتح هذه الدردشة بعد)$/);
      await warning.scrollIntoViewIfNeeded();
      await expect(warning).toBeVisible();
    },
  },
  {
    screen: "web-chat-draft",
    states: ["default", "rtl"],
    prepare: async (page) => {
      await page.getByRole("link", { name: /^(Popups|النوافذ المنبثقة)$/ }).click();
      await page.getByRole("button", { name: /Draft with AI|صِغها بالذكاء الاصطناعي/ }).click();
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
          await mockWebChat(
            page,
            state === "rtl" ? (shot.states.includes("noOrigin") ? "noOrigin" : "default") : state,
          );
          await page.clock.setFixedTime(SHOT_TIME);
          await page.goto(ROUTE);
          if (state !== "loading") await page.waitForLoadState("networkidle");
          else await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
          await page.evaluate(() => document.fonts.ready);
          await shot.prepare?.(page, state);
          mkdirSync(`${SHOTS_DIR}/${shot.screen}`, { recursive: true });
          await page.screenshot({ path: `${SHOTS_DIR}/${shot.screen}/${name}.png`, fullPage: true });
          await expect(page).toHaveScreenshot(`${shot.screen}/${name}.png`, { fullPage: true });
        });
      }
    }
  }
}
