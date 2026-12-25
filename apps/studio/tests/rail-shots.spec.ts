import { mkdirSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { BOT, mockAgents, SHOT_TIME, SHOTS_DIR, WS } from "./agents-fixtures";
import { mockInbox } from "./inbox-fixtures";
import { THEMES } from "./screens";

/**
 * ADR-092 collapsed column: the notch for every row, in every group, light and dark, left-to-right
 * and right-to-left (Eyad, 2026-12-13: the notch broke apart on Settings when collapsed). Each shot
 * is the column plus the content edge the notch joins.
 */
const ROWS: { name: string; route: string }[] = [
  { name: "agents", route: `/w/${WS}` },
  { name: "knowledge", route: `/w/${WS}/b/${BOT}/knowledge` },
  { name: "tables", route: `/w/${WS}/b/${BOT}/tables` },
  { name: "integrations", route: `/w/${WS}/b/${BOT}/connections` },
  { name: "conversations", route: `/w/${WS}/b/${BOT}/runs` },
  { name: "inbox", route: `/w/${WS}/inbox` },
  { name: "pipelines", route: `/w/${WS}/pipelines` },
  { name: "team", route: `/w/${WS}/settings/members` },
  { name: "workspaces", route: `/w/${WS}/agency` },
  { name: "settings", route: `/w/${WS}/settings/general` },
];

for (const row of ROWS)
  for (const theme of THEMES)
    for (const dir of ["ltr", "rtl"] as const)
      for (const collapsed of [true, false]) {
        const name = `${row.name}-${collapsed ? "collapsed" : "expanded"}-${dir}-${theme}`;
        test(`rail ${name}`, async ({ page }) => {
          await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
          await page.addInitScript(
            ([t, c, r]) => {
              localStorage.setItem("wakeel-studio-theme", t);
              localStorage.setItem("wakeel-studio-sidebar", c ? "collapsed" : "expanded");
              if (r) localStorage.setItem("wakeel-studio-locale", "ar");
            },
            [theme, collapsed, dir === "rtl"] as const,
          );
          await page.setViewportSize({ width: 1280, height: 720 });
          await mockAgents(page, "default");
          await mockInbox(page, "default");
          await page.clock.setFixedTime(SHOT_TIME);
          await page.goto(row.route);
          await page.waitForLoadState("networkidle");
          await page.evaluate(() => document.fonts.ready);
          const nav = page.locator(".wk-frame-nav");
          await expect(nav.locator('.wk-frame-nav__rows [aria-current="page"]')).toHaveCount(1);
          const box = await nav.boundingBox();
          if (!box) throw new Error("No column on the page");
          // The column and 48 px of the content it cuts into, on whichever side the content is.
          const reach = 48;
          const clip =
            dir === "rtl"
              ? { x: box.x - reach, y: 0, width: box.width + reach, height: 720 }
              : { x: 0, y: 0, width: box.width + reach, height: 720 };
          mkdirSync(`${SHOTS_DIR}/rail`, { recursive: true });
          await page.screenshot({ path: `${SHOTS_DIR}/rail/${name}.png`, clip });
          await expect(page).toHaveScreenshot(`rail/${name}.png`, { clip });
        });
      }
