import { mkdirSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import { mockAgents, SHOT_TIME, SHOTS_DIR, SIZES, WS } from "./agents-fixtures";
import { type CrmState, mockCrm, OPEN_DEAL } from "./crm-fixtures";
import { THEMES } from "./screens";

/**
 * The CRM screens (ADR-115) for the screenshot review (design system §8): the deals board with a
 * deal open, tasks, and the pipeline settings, light and dark at both desktop sizes, with empty,
 * loading, error and `rtl` (the Arabic interface over Arabic data).
 */
type ShotState = CrmState | "rtl";

const SHOTS: {
  screen: string;
  route: string;
  states: ShotState[];
  prepare?: (page: Page, state: ShotState) => Promise<void>;
}[] = [
  { screen: "deals", route: `/w/${WS}/deals`, states: ["default", "empty", "loading", "error", "rtl"] },
  {
    screen: "deal-sheet",
    route: `/w/${WS}/deals?deal=${OPEN_DEAL}`,
    states: ["default", "rtl"],
    prepare: async (page) => {
      await expect(page.getByRole("dialog")).toBeVisible();
      await expect(page.getByRole("dialog")).toContainText(/Mark as won|إغلاق بالفوز/);
    },
  },
  {
    screen: "deal-history",
    route: `/w/${WS}/deals?deal=${OPEN_DEAL}`,
    states: ["default", "rtl"],
    prepare: async (page) => {
      await page.getByRole("tab", { name: /History|السجل/ }).click();
      await expect(page.getByRole("dialog")).toContainText(/اتفاق شفهي/);
    },
  },
  {
    screen: "deal-tasks",
    route: `/w/${WS}/deals?deal=${OPEN_DEAL}`,
    states: ["default"],
    prepare: async (page) => {
      await page.getByRole("tab", { name: /Tasks|المهام/ }).click();
      await expect(page.getByRole("dialog")).toContainText(/Send the signed contract/);
    },
  },
  {
    // The same deals as a table, sorted by value (ADR-119 §4).
    screen: "deals-table",
    route: `/w/${WS}/deals`,
    states: ["default", "rtl"],
    prepare: async (page) => {
      await page.getByRole("radio", { name: /^Table$|^جدول$/ }).click();
      await expect(page.getByRole("table")).toBeVisible();
    },
  },
  { screen: "tasks", route: `/w/${WS}/tasks`, states: ["default", "empty", "loading", "error", "rtl"] },
  { screen: "pipelines", route: `/w/${WS}/pipelines`, states: ["default", "error", "rtl"] },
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
          await mockCrm(page, state === "rtl" ? "default" : state);
          await page.clock.setFixedTime(SHOT_TIME);
          await page.goto(shot.route);
          if (state !== "loading") await page.waitForLoadState("networkidle");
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
