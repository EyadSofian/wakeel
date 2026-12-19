import { mkdirSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import { mockAgents, SHOT_TIME, SHOTS_DIR, SIZES, WS } from "./agents-fixtures";
import { type InboxState, mockInbox, OPEN_THREAD } from "./inbox-fixtures";
import { THEMES } from "./screens";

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
          await mockInbox(page, state === "rtl" ? "default" : state);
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
