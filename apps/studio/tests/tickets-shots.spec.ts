import { mkdirSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import axe from "axe-core";
import { mockAgents, SHOT_TIME, SHOTS_DIR, SIZES, WS } from "./agents-fixtures";
import { mockInbox, OPEN_THREAD } from "./inbox-fixtures";
import { THEMES } from "./screens";
import { mockTickets, TICKET, type TicketsState } from "./tickets-fixtures";

/** The tickets screens (ADR-139) for the screenshot review (design system §8). */
type State = TicketsState | "rtl";
const SHOTS: { screen: string; route: string; states: State[]; prepare?: (page: Page) => Promise<void> }[] = [
  { screen: "tickets", route: `/w/${WS}/tickets`, states: ["default", "empty", "loading", "error", "rtl"] },
  {
    screen: "ticket-sheet",
    route: `/w/${WS}/tickets?ticket=${TICKET}`,
    states: ["default", "loading", "error", "rtl"],
  },
  {
    screen: "ticket-solve",
    route: `/w/${WS}/tickets?ticket=${TICKET}`,
    states: ["default", "rtl"],
    prepare: (page) => page.getByRole("button", { name: /^(Solve|حل)$/ }).click(),
  },
  {
    screen: "ticket-new",
    route: `/w/${WS}/tickets`,
    states: ["default", "rtl"],
    prepare: (page) => page.getByRole("button", { name: /^(New ticket|تذكرة جديدة)$/ }).click(),
  },
  { screen: "inbox-ticket", route: `/w/${WS}/inbox?thread=${OPEN_THREAD}`, states: ["default", "rtl"] },
];

for (const shot of SHOTS)
  for (const theme of THEMES)
    for (const [width, height] of SIZES)
      for (const state of shot.states) {
        const name = `${state}-${theme}-${width}`;
        test(`${shot.screen} ${name}`, async ({ page }) => {
          await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
          await page.addInitScript((t) => localStorage.setItem("wakeel-studio-theme", t), theme);
          if (state === "rtl") await page.addInitScript(() => localStorage.setItem("wakeel-studio-locale", "ar"));
          await page.setViewportSize({ width, height });
          await mockAgents(page, "default");
          await mockInbox(page, "default");
          await mockTickets(page, state === "rtl" ? "default" : state);
          // The mocked stream ends at once, and each reconnect would ask again and hide the error.
          if (state === "error") await page.route("**/inbox/events", () => undefined);
          await page.clock.setFixedTime(SHOT_TIME);
          await page.goto(shot.route);
          if (state === "loading") await expect(page.locator("h1, [role=dialog]").first()).toBeVisible();
          else await page.waitForLoadState("networkidle");
          // The error shows once the retries are used up, and only then is nothing left loading.
          if (state === "error") {
            await expect(page.getByText("Something went wrong on our side").last()).toBeVisible({ timeout: 15_000 });
            await expect(page.locator(".wk-skeleton, [aria-busy=true]")).toHaveCount(0, { timeout: 15_000 });
          }
          await page.evaluate(() => document.fonts.ready);
          await shot.prepare?.(page);
          if (width === 1440 && (state === "default" || state === "rtl")) {
            await page.evaluate(axe.source);
            const found = await page.evaluate(async () => {
              const r = await (window as unknown as { axe: typeof axe }).axe.run(document, {
                runOnly: ["wcag2a", "wcag2aa"],
              });
              return r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`);
            });
            expect(found).toEqual([]);
          }
          mkdirSync(`${SHOTS_DIR}/${shot.screen}`, { recursive: true });
          await page.screenshot({ path: `${SHOTS_DIR}/${shot.screen}/${name}.png` });
          await expect(page).toHaveScreenshot(`${shot.screen}/${name}.png`);
        });
      }
