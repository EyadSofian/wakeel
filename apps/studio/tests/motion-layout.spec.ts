import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, type Page, test } from "@playwright/test";
import { BOT, mockAgents, SPEC, WS } from "./agents-fixtures";

/**
 * ADR-101 motion review. Frames at 0, 25, 50, 75 and 100 % of:
 * - the column folding as Build opens (its width over `--duration-slow`; the canvas follows it with
 *   no jump and no blank frame);
 * - the theme button's icons trading places (`--duration-base`, `--motion-swap-*`).
 * Normal and reduced motion. Writes apps/studio/.motion/layout/.
 */
const MOTION = fileURLToPath(new URL("../.motion/layout", import.meta.url));

/** Pauses every running animation and transition at `ms`. */
const at = (page: Page, ms: number) =>
  page.evaluate((t) => {
    for (const a of document.getAnimations()) {
      a.pause();
      a.currentTime = t;
    }
  }, ms);

for (const reduced of [false, true]) {
  const mode = reduced ? "reduced" : "normal";

  test(`motion: the column folds as Build opens, ${mode}`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: reduced ? "reduce" : "no-preference" });
    await page.addInitScript(() => localStorage.setItem("wakeel-studio-sidebar", "expanded"));
    await page.setViewportSize({ width: 1440, height: 900 });
    await mockAgents(page, "default");
    await page.goto(`/w/${WS}/b/${BOT}/knowledge`);
    await page.waitForLoadState("networkidle");
    const nav = page.locator(".wk-frame-nav");
    const from = (await nav.boundingBox())?.width ?? 0;
    expect(from).toBe(232);
    // The width transition is caught as it starts: the route change and the fold land in one frame.
    await page.evaluate(() => {
      (window as unknown as { __widths: number[] }).__widths = [];
      const el = document.querySelector(".wk-frame-nav");
      const tick = () => {
        if (!el) return;
        (window as unknown as { __widths: number[] }).__widths.push(el.getBoundingClientRect().width);
        if ((window as unknown as { __widths: number[] }).__widths.length < 40) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    await nav.getByRole("link", { name: SPEC.name }).click();
    await expect(nav).toHaveAttribute("data-collapsed", "true");
    const total = reduced ? 80 : 200;
    mkdirSync(MOTION, { recursive: true });
    for (const pct of [0, 25, 50, 75, 100]) {
      await at(page, (total * pct) / 100);
      await page.screenshot({ path: `${MOTION}/fold-${mode}-${String(pct).padStart(3, "0")}.png` });
    }
    await page.evaluate(() => {
      for (const a of document.getAnimations()) a.finish();
    });
    await expect.poll(async () => (await nav.boundingBox())?.width).toBe(76);
    // The column's width only ever shrinks on the way: no jump back, no frame at zero.
    const widths = await page.evaluate(() => (window as unknown as { __widths: number[] }).__widths);
    for (let i = 1; i < widths.length; i++) expect(widths[i]).toBeLessThanOrEqual((widths[i - 1] ?? 0) + 0.5);
    expect(Math.min(...widths)).toBeGreaterThanOrEqual(76);
  });

  test(`motion: the theme icons trade places, ${mode}`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: reduced ? "reduce" : "no-preference" });
    await page.addInitScript(() => localStorage.setItem("wakeel-studio-theme", "light"));
    await page.setViewportSize({ width: 1440, height: 900 });
    await mockAgents(page, "default");
    await page.goto(`/w/${WS}`);
    await page.waitForLoadState("networkidle");
    const button = page.getByRole("button", { name: "Switch to the dark theme" });
    const box = await button.boundingBox();
    if (!box) throw new Error("No theme button");
    const clip = { x: box.x - 8, y: box.y - 8, width: box.width + 16, height: box.height + 16 };
    await button.click();
    const total = reduced ? 80 : 160;
    mkdirSync(MOTION, { recursive: true });
    for (const pct of [0, 25, 50, 75, 100]) {
      await at(page, (total * pct) / 100);
      await page.screenshot({ path: `${MOTION}/theme-${mode}-${String(pct).padStart(3, "0")}.png`, clip });
    }
    await page.evaluate(() => {
      for (const a of document.getAnimations()) a.finish();
    });
    const sun = page.locator(".wk-theme-switch__icon--sun");
    const moon = page.locator(".wk-theme-switch__icon--moon");
    await expect(sun).toHaveCSS("opacity", "1");
    await expect(moon).toHaveCSS("opacity", "0");
    // Reduced motion: only the opacity changes; nothing turns or shrinks.
    if (reduced) {
      await expect(moon).toHaveCSS("rotate", "0deg");
      await expect(moon).toHaveCSS("scale", "1");
    }
  });
}
