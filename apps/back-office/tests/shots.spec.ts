import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { type MockState, mockApi } from "./mock-api";

/**
 * `pnpm back-office:shots [--update]` (design system §8, ADR-092): every Back Office page in light and
 * dark at 1440 and 1280, with empty, loading and error where the page loads data, and an Arabic
 * state that mirrors the frame. Writes apps/back-office/.shots/<screen>/<state>-<theme>-<width>.png.
 */
const SHOTS_DIR = fileURLToPath(new URL("../.shots", import.meta.url));
const SHOT_TIME = new Date("2026-12-10T13:40:00.000Z");
type State = MockState | "rtl";
const LISTS: State[] = ["default", "empty", "loading", "error", "rtl"];
const SCREENS: { id: string; route: string; states: State[]; ready?: string; open?: RegExp }[] = [
  { id: "overview", route: "/admin/", states: LISTS },
  { id: "users", route: "/admin/users", states: LISTS },
  { id: "workspaces", route: "/admin/workspaces", states: LISTS },
  { id: "workspace", route: "/admin/workspaces/ws_0", states: ["default", "loading", "error", "rtl"] },
  { id: "admins", route: "/admin/admins", states: ["default", "empty", "rtl"] },
  { id: "audit", route: "/admin/audit", states: ["default", "empty", "rtl"] },
  { id: "plans", route: "/admin/plans", states: LISTS },
  { id: "plan-new", route: "/admin/plans", states: ["default", "rtl"], open: /^(New plan|خطة جديدة)$/ },
  { id: "plan", route: "/admin/plans/business", states: ["default", "loading", "error", "rtl"] },
  { id: "plan-publish", route: "/admin/plans/business", states: ["default", "rtl"], open: /^(Publish|نشر)$/ },
  { id: "subscriptions", route: "/admin/subscriptions", states: LISTS },
  { id: "workspace-suspend", route: "/admin/workspaces/ws_0", states: ["default", "rtl"], open: /^(Suspend|تعليق)$/ },
  { id: "integrations", route: "/admin/integrations", states: ["default"] },
];
const ONLY = process.env["REVIEW_SCREEN"];

for (const screen of SCREENS.filter((s) => !ONLY || s.id === ONLY))
  for (const theme of ["light", "dark"] as const)
    for (const [width, height] of [
      [1440, 900],
      [1280, 720],
    ] as const)
      for (const state of screen.states) {
        const name = `${state}-${theme}-${width}`;
        test(`${screen.id} ${name}`, async ({ page }) => {
          await page.addInitScript(
            ([t, rtl]) => {
              localStorage.setItem("wakeel-studio-theme", t);
              localStorage.setItem("wakeel-studio-locale", rtl ? "ar" : "en");
            },
            [theme, state === "rtl"] as const,
          );
          await page.setViewportSize({ width, height });
          await mockApi(page, state === "rtl" ? "default" : state);
          await page.clock.setFixedTime(SHOT_TIME);
          await page.goto(screen.route);
          if (state !== "loading") await page.waitForLoadState("networkidle");
          // A 500 is retried twice before it is shown; shoot the problem, not the skeleton.
          if (state === "error")
            await expect(page.getByText("Something went wrong on our side").first()).toBeVisible({ timeout: 10_000 });
          // A dialog state: press the button that opens it, then shoot the dialog over the page.
          if (screen.open !== undefined) {
            await page.getByRole("button", { name: screen.open }).first().click();
            await expect(page.getByRole("dialog")).toBeVisible();
          }
          await page.evaluate(() => document.fonts.ready);
          mkdirSync(`${SHOTS_DIR}/${screen.id}`, { recursive: true });
          await page.screenshot({ path: `${SHOTS_DIR}/${screen.id}/${name}.png` });
          await expect(page).toHaveScreenshot(`${screen.id}/${name}.png`);
        });
      }
