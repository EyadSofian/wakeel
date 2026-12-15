import { mkdirSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import { SHOT_TIME, SHOTS_DIR, WS } from "./agents-fixtures";
import { mockBilling, mockWelcome, type WelcomeScenario } from "./billing-fixtures";
import { mockApi } from "./mock-api";
import { say } from "./say";
import { THEMES } from "./screens";

/**
 * `/billing/welcome` (ADR-106 amendment 9) for the screenshot review (design system §8): where Polar
 * sends a buyer who paid before having an account. Light and dark, both desktop sizes and the phone
 * size the auth shell is built for, `rtl` (the Arabic interface over Arabic and mixed workspace
 * names), and one shot per thing the page must say.
 */

type ShotState = "default" | "rtl";

interface Shot {
  screen: string;
  scenario: WelcomeScenario;
  states: ShotState[];
  /** The two shots that end on the workspace's billing page are desktop only, like that page. */
  desktopOnly?: boolean;
  prepare?: (page: Page, state: ShotState) => Promise<void>;
}

const ROUTE = "/billing/welcome?checkout=chk_shot_0001";
const BILLING = new RegExp(`/w/${WS}/settings/billing$`);

const startPlan = async (page: Page) => {
  await page.getByRole("button", { name: await say(page, "billingWelcome.ready.start") }).click();
};

const SHOTS: Shot[] = [
  {
    // Paid, no account yet: the way to one, in this browser.
    screen: "billing-welcome-signed-out",
    scenario: "signed-out",
    states: ["default", "rtl"],
  },
  {
    // The claim has not answered yet.
    screen: "billing-welcome-loading",
    scenario: "loading",
    states: ["default"],
  },
  {
    // The claim read failed: what happened and a way to try again.
    screen: "billing-welcome-error",
    scenario: "error",
    states: ["default", "rtl"],
    prepare: async (page) => {
      // The query retries before it gives up, so the error arrives after the network goes quiet.
      await expect(page.getByRole("alert")).toBeVisible({ timeout: 15_000 });
    },
  },
  {
    // Checkout opened, Polar has not confirmed: a calm wait that checks every few seconds.
    screen: "billing-welcome-waiting",
    scenario: "waiting",
    states: ["default", "rtl"],
  },
  {
    // Two minutes (fake clock) without Polar's word: say so, and who to write to.
    screen: "billing-welcome-late",
    scenario: "late",
    states: ["default", "rtl"],
    prepare: async (page) => {
      await page.clock.runFor(125_000);
      await expect(page.getByText(await say(page, "billingWelcome.late.bannerTitle"))).toBeVisible();
    },
  },
  {
    // Paid, two workspaces owned and one only built in: nothing chosen until the buyer picks.
    screen: "billing-welcome-ready",
    scenario: "ready-two",
    states: ["default", "rtl"],
  },
  {
    // The long-named workspace chosen: the border says which.
    screen: "billing-welcome-ready-chosen",
    scenario: "ready-two",
    states: ["default"],
    prepare: async (page) => {
      await page.getByRole("radio").nth(1).check();
      await page.mouse.move(0, 0);
    },
  },
  {
    // One workspace owned: it is chosen already.
    screen: "billing-welcome-ready-one",
    scenario: "ready-one",
    states: ["default", "rtl"],
  },
  {
    // No workspace yet (a new account): the page asks for one by name.
    screen: "billing-welcome-ready-none",
    scenario: "ready-none",
    states: ["default", "rtl"],
  },
  {
    // "Create a new workspace" chosen next to existing ones, with a name typed.
    screen: "billing-welcome-ready-new",
    scenario: "ready-two",
    states: ["default", "rtl"],
    prepare: async (page, state) => {
      await page.getByRole("radio", { name: await say(page, "billingWelcome.ready.new") }).check();
      await page
        .getByRole("textbox", { name: await say(page, "auth.newWorkspace.name") })
        .fill(state === "rtl" ? "مطاعم الشام Express" : "Levant Kitchens");
      await page.mouse.move(0, 0);
    },
  },
  {
    // The api refused the claim: its title and fix beside the button.
    screen: "billing-welcome-claim-error",
    scenario: "claim-error",
    states: ["default", "rtl"],
    prepare: async (page) => {
      await startPlan(page);
      await expect(page.getByRole("alert")).toBeVisible();
      await page.mouse.move(0, 0);
    },
  },
  {
    // Nothing to claim in this browser.
    screen: "billing-welcome-none",
    scenario: "none",
    states: ["default", "rtl"],
  },
  {
    // Already claimed: straight to the workspace's billing page.
    screen: "billing-welcome-claimed",
    scenario: "claimed",
    states: ["default"],
    desktopOnly: true,
    prepare: async (page) => {
      await expect(page).toHaveURL(BILLING);
      await expect(page.getByRole("heading", { name: await say(page, "billing.payments.title") })).toBeVisible();
    },
  },
  {
    // "Start my plan" on the only workspace: claimed, then its billing page.
    screen: "billing-welcome-started",
    scenario: "ready-one",
    states: ["default"],
    desktopOnly: true,
    prepare: async (page) => {
      await startPlan(page);
      await expect(page).toHaveURL(BILLING);
      await expect(page.getByRole("heading", { name: await say(page, "billing.payments.title") })).toBeVisible();
    },
  },
];

const DESKTOP: [number, number][] = [
  [1440, 900],
  [1280, 720],
];
/** The auth shell's sizes: it drops its brand panel below 900 px, where most of these visits happen. */
const AUTH_SIZES: [number, number][] = [...DESKTOP, [390, 844]];

const only = process.env["REVIEW_SCREEN"];

for (const shot of SHOTS.filter((s) => !only || s.screen.startsWith(only))) {
  for (const theme of THEMES) {
    for (const [width, height] of shot.desktopOnly ? DESKTOP : AUTH_SIZES) {
      for (const state of shot.states) {
        const name = `${state}-${theme}-${width}`;
        test(`${shot.screen} ${name}`, async ({ page }) => {
          const rtl = state === "rtl";
          await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
          await page.addInitScript((t) => localStorage.setItem("wakeel-studio-theme", t), theme);
          if (rtl) await page.addInitScript(() => localStorage.setItem("wakeel-studio-locale", "ar"));
          await page.setViewportSize({ width, height });
          await mockApi(page, shot.scenario === "signed-out" ? "signed-out" : rtl ? "rtl" : "default");
          // The claimed shots end on the billing page, which reads a Polar plan and its payments.
          if (shot.desktopOnly) await mockBilling(page, "polar", "default", rtl);
          await mockWelcome(page, shot.scenario, rtl);
          // The late wait needs time to pass; every other shot stands still.
          if (shot.scenario === "late") await page.clock.install({ time: SHOT_TIME });
          else await page.clock.setFixedTime(SHOT_TIME);
          await page.goto(ROUTE);
          if (shot.scenario !== "loading") await page.waitForLoadState("networkidle");
          await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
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
