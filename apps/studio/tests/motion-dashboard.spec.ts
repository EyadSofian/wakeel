import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { duration } from "@wakeel/ui/motion";
import { mockApi, WS } from "./mock-api";
import { selectedScreens } from "./screens";

const directory = fileURLToPath(new URL("../.motion/home", import.meta.url));
test.use({ video: "on", viewport: { width: 1440, height: 900 } });

for (const reduced of [false, true]) {
  test(`dashboard section entry ${reduced ? "reduced" : "normal"}`, async ({ page }) => {
    test.skip(!selectedScreens().some((screen) => screen.id === "home"), "Home review only");
    await page.emulateMedia({ reducedMotion: reduced ? "reduce" : "no-preference" });
    await mockApi(page, "default");
    await page.goto(`/w/${WS}`);
    await expect(page.getByRole("heading", { level: 1, name: /^Good (morning|afternoon|evening)/ })).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    // ADR-092: the labelled dark column, with exactly one row cut into the content.
    await expect(page.locator(".wk-frame-nav")).toHaveCSS("width", "232px");
    await expect(page.locator('nav[aria-label="Studio"] [aria-current="page"]')).toHaveCount(1);
    const section = page.locator(".wk-section-enter").first();
    await expect(section).toHaveCSS("animation-name", reduced ? "none" : "wk-section-enter");
    const timing = await section.evaluate((element) => {
      const animation = element.getAnimations().find((item) => item instanceof CSSAnimation);
      if (!animation) return { durationMs: 0, frames: [] };
      animation.pause();
      return {
        durationMs: Number(animation.effect?.getTiming().duration),
        frames: (animation.effect as KeyframeEffect).getKeyframes(),
      };
    });
    expect(timing.durationMs).toBe(reduced ? 0 : duration.slow * 1000);
    mkdirSync(directory, { recursive: true });
    const mode = reduced ? "reduced" : "normal";
    writeFileSync(`${directory}/section-entry-${mode}-timing.json`, JSON.stringify(timing, null, 2));
    for (const percent of reduced ? [100] : [0, 25, 50, 75, 100]) {
      if (!reduced) {
        await section.evaluate(
          (element, time) => {
            for (const animation of element.getAnimations()) animation.currentTime = time;
          },
          (timing.durationMs * percent) / 100,
        );
      }
      await page.screenshot({ path: `${directory}/section-entry-${mode}-${percent}.png`, animations: "allow" });
    }
    const home = page.getByRole("navigation", { name: "Studio" }).getByRole("link", { name: "Agents", exact: true });
    await home.focus();
    await expect(home).toHaveCSS("outline-width", "2px");
  });
}
