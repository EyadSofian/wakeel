import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { BOT, mockAgents, WS } from "./agents-fixtures";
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

for (const dir of ["ltr", "rtl"] as const)
  for (const reduced of [false, true]) {
    test(`scrolling keeps the sidebar joined to the page (${dir}, reduced: ${reduced})`, async ({ page }) => {
      await page.emulateMedia({ reducedMotion: reduced ? "reduce" : "no-preference" });
      await page.addInitScript((direction) => {
        localStorage.setItem("wakeel-studio-sidebar", "expanded");
        if (direction === "rtl") localStorage.setItem("wakeel-studio-locale", "ar");
      }, dir);
      await page.setViewportSize({ width: 1280, height: 480 });
      await mockAgents(page, "default");
      await page.goto(`/w/${WS}/b/${BOT}/tables`);
      const rows = page.locator(".wk-frame-nav__rows");
      const notch = rows.locator(".wk-frame-notch");
      await expect(notch).toBeVisible();
      await expect(rows).toHaveCSS("scrollbar-width", "none");
      await expect(rows).toHaveCSS("scroll-behavior", reduced ? "auto" : "smooth");
      await expect(page.locator("main")).toHaveCSS("scrollbar-width", "none");
      await expect(page.locator("main")).toHaveCSS("scroll-behavior", reduced ? "auto" : "smooth");
      const gap = await notch.evaluate((element, direction) => {
        const tab = element.getBoundingClientRect();
        const content = document.querySelector(".wk-frame__content")?.getBoundingClientRect();
        if (!content) throw new Error("No dashboard content");
        return direction === "rtl" ? tab.left - content.right : content.left - tab.right;
      }, dir);
      expect(Math.abs(gap)).toBeLessThan(1);
      await rows.evaluate((element) => element.scrollTo(0, element.scrollHeight));
      await expect.poll(() => rows.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
      await expect
        .poll(() => rows.evaluate((element) => element.scrollHeight - element.clientHeight - element.scrollTop))
        .toBeLessThan(1);
      await rows.evaluate((element) => element.scrollTo(0, 0));
      await expect.poll(() => rows.evaluate((element) => element.scrollTop)).toBe(0);
      await rows.hover();
      await page.mouse.wheel(0, 300);
      await expect.poll(() => rows.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);

      await page.goto(`/w/${WS}`);
      const main = page.locator("main");
      await expect(main).toBeVisible();
      await expect
        .poll(() => main.evaluate((element) => element.scrollHeight - element.clientHeight))
        .toBeGreaterThan(0);
      await main.hover();
      await page.mouse.wheel(0, 300);
      await expect.poll(() => main.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
    });
  }
