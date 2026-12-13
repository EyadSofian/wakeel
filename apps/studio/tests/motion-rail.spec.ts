import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { mockAgents, WS } from "./agents-fixtures";
import { THEMES } from "./screens";

/**
 * The folded column's brand (Eyad, 2026-12-13): hovering the mark turns it into the expand icon.
 * Frames of the crossfade for the motion review, LTR and RTL, light and dark. Writes
 * apps/studio/.motion/rail/.
 */
const MOTION = fileURLToPath(new URL("../.motion/rail", import.meta.url));

for (const dir of ["ltr", "rtl"] as const)
  for (const theme of THEMES)
    test(`motion: the mark turns into expand on hover, ${dir} ${theme}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: theme });
      await page.addInitScript(
        ([t, r]) => {
          localStorage.setItem("wakeel-studio-theme", t);
          localStorage.setItem("wakeel-studio-sidebar", "collapsed");
          if (r) localStorage.setItem("wakeel-studio-locale", "ar");
        },
        [theme, dir === "rtl"] as const,
      );
      await page.setViewportSize({ width: 1280, height: 720 });
      await mockAgents(page, "default");
      await page.goto(`/w/${WS}`);
      await page.waitForLoadState("networkidle");
      const unfold = page.locator(".wk-frame-brand__unfold");
      const box = await unfold.boundingBox();
      if (!box) throw new Error("No brand button");
      const clip = { x: box.x - 16, y: box.y - 16, width: box.width + 32, height: box.height + 32 };
      mkdirSync(MOTION, { recursive: true });
      await unfold.hover();
      // Every running transition paused and set to the same moment, then shot.
      for (const ms of [0, 40, 80, 120, 160]) {
        await page.evaluate((t) => {
          for (const a of document.getAnimations()) {
            a.pause();
            a.currentTime = t;
          }
        }, ms);
        await page.screenshot({ path: `${MOTION}/unfold-${dir}-${theme}-${String(ms).padStart(3, "0")}.png`, clip });
      }
      const swap = page.locator(".wk-frame-brand__swap");
      await page.evaluate(() => {
        for (const a of document.getAnimations()) a.finish();
      });
      await expect(swap).toHaveCSS("opacity", "1");
    });
