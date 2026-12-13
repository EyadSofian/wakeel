import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { mockApi } from "./mock-api";

/**
 * ADR-094 sign-in scene, frame by frame. Every running animation is paused and set to the same
 * point of the loop, then the brand panel is shot: the question, the typing, the wire to Knowledge
 * drawing and the card lit, the answer streaming, its source, and the reset. Writes
 * apps/studio/.motion/auth/<dir>-<theme>-<ms>.png for the motion review.
 */
const OUT = fileURLToPath(new URL("../.motion/auth", import.meta.url));
const POINTS = [500, 1500, 2300, 3500, 4500, 6000, 9300];

for (const dir of ["ltr", "rtl"] as const)
  for (const theme of ["light", "dark"] as const) {
    test(`sign-in scene ${dir} ${theme}`, async ({ page }) => {
      await page.addInitScript(
        ([t, r]) => {
          localStorage.setItem("wakeel-studio-theme", t);
          if (r) localStorage.setItem("wakeel-studio-locale", "ar");
        },
        [theme, dir === "rtl"] as const,
      );
      await page.setViewportSize({ width: 1440, height: 900 });
      await mockApi(page, "signed-out");
      await page.goto("/sign-in");
      const panel = page.locator(".wk-signin__brand");
      await expect(panel.locator(".wk-scene__agent")).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      mkdirSync(OUT, { recursive: true });
      for (const ms of POINTS) {
        await page.evaluate((t) => {
          for (const a of document.getAnimations()) {
            a.pause();
            a.currentTime = t;
          }
        }, ms);
        await panel.screenshot({
          path: `${OUT}/${dir}-${theme}-${String(ms).padStart(5, "0")}.png`,
          animations: "allow",
        });
      }
    });
  }
