import { mkdirSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import { BOT, mockAgents, SHOT_TIME, SHOTS_DIR, SIZES, WS } from "./agents-fixtures";
import { mockCards } from "./crm-fixtures";
import { mockInbox } from "./inbox-fixtures";
import { THEMES } from "./screens";

/**
 * The card library and the card builder (ADR-116) for the screenshot review (design system §8):
 * the library with its suggestions, the workspace's own cards, the developer tab and the editor,
 * light and dark at both desktop sizes, and `rtl` (the Arabic interface).
 */
type ShotState = "default" | "rtl";

async function openLibrary(page: Page) {
  const browse = page.getByRole("button", { name: /Browse cards|تصفّح البطاقات/ });
  if (!(await browse.isVisible())) await page.getByRole("button", { name: /^(Add component|إضافة مكوّن)$/ }).click();
  await browse.click();
  await expect(page.getByRole("dialog")).toBeVisible();
}

const SHOTS: { screen: string; states: ShotState[]; prepare: (page: Page) => Promise<void> }[] = [
  { screen: "card-library", states: ["default", "rtl"], prepare: openLibrary },
  {
    screen: "card-library-yours",
    states: ["default", "rtl"],
    prepare: async (page) => {
      await openLibrary(page);
      await page.getByRole("tab", { name: /Your cards|بطاقاتك/ }).click();
      await expect(page.getByRole("dialog")).toContainText(/Transcribe voice note|تفريغ رسالة صوتية/);
    },
  },
  {
    screen: "card-library-developer",
    states: ["default"],
    prepare: async (page) => {
      await openLibrary(page);
      await page.getByRole("tab", { name: /Developer|للمطوّرين/ }).click();
      await page.getByRole("button", { name: /Insert an example|إدراج مثال/ }).click();
    },
  },
  {
    screen: "card-editor",
    states: ["default", "rtl"],
    prepare: async (page) => {
      await openLibrary(page);
      await page.getByRole("button", { name: /Create card|إنشاء بطاقة/ }).click();
      await expect(page.getByRole("dialog")).toContainText(/Create a card|إنشاء بطاقة/);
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
          await mockInbox(page, "default");
          await mockCards(page);
          await page.clock.setFixedTime(SHOT_TIME);
          await page.goto(`/w/${WS}/b/${BOT}`);
          await page.waitForLoadState("networkidle");
          await page.evaluate(() => document.fonts.ready);
          await shot.prepare(page);
          mkdirSync(`${SHOTS_DIR}/${shot.screen}`, { recursive: true });
          await page.screenshot({ path: `${SHOTS_DIR}/${shot.screen}/${name}.png` });
          await expect(page).toHaveScreenshot(`${shot.screen}/${name}.png`);
        });
      }
    }
  }
}
