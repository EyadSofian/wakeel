import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { build, duration, stagger } from "@wakeel/ui/motion";
import { BOT, mockAgents, WS } from "./agents-fixtures";

/**
 * ADR-086 Build motion (`pnpm studio:motion --screen agent-build`): the agent's cards arriving one
 * after another, and the inspector drawer sliding in from the end edge. Each is checked for its
 * timing against motion.ts and recorded as frames at 0, 25, 50, 75 and 100%, at normal and reduced
 * motion. Writes apps/studio/.motion/agent-build/.
 */

const directory = fileURLToPath(new URL("../.motion/agent-build", import.meta.url));
test.use({ video: "on", viewport: { width: 1440, height: 900 } });

// Agent screens are not in screens.ts (they have their own mock); run with no filter or this one.
const run = () => [undefined, "agent-build"].includes(process.env["REVIEW_SCREEN"]);

for (const reduced of [false, true]) {
  const mode = reduced ? "reduced" : "normal";

  test(`build sequence ${mode}`, async ({ page }) => {
    test.skip(!run(), "Build review only");
    await page.emulateMedia({ reducedMotion: reduced ? "reduce" : "no-preference" });
    await mockAgents(page, "default");
    await page.goto(`/w/${WS}/b/${BOT}`);
    const cards = page.locator(".react-flow__node .wk-build-in");
    await expect(cards.first()).toBeVisible();
    await page.evaluate(() => document.fonts.ready);

    // Freeze every card's animation at the same moment, then step the whole sequence through.
    const timing = await cards.evaluateAll((elements) =>
      elements.map((element) => {
        const animation = element.getAnimations().find((item) => item instanceof CSSAnimation);
        animation?.pause();
        const t = animation?.effect?.getTiming();
        return { delay: Number(t?.delay ?? 0), duration: Number(t?.duration ?? 0) };
      }),
    );
    const step = reduced ? 0 : stagger.build.each * 1000;
    for (const [i, t] of timing.entries()) {
      expect(t.delay).toBeCloseTo(Math.min(i, stagger.build.maxItems - 1) * step, 0);
    }
    expect(timing[0]?.duration).toBe(reduced ? duration.instant * 1000 : duration.slower * 1000);

    const total = Math.max(...timing.map((t) => t.delay + t.duration));
    mkdirSync(directory, { recursive: true });
    writeFileSync(`${directory}/sequence-${mode}-timing.json`, JSON.stringify({ total, cards: timing }, null, 2));
    for (const percent of reduced ? [100] : [0, 25, 50, 75, 100]) {
      await cards.evaluateAll(
        (elements, time) => {
          for (const element of elements) for (const animation of element.getAnimations()) animation.currentTime = time;
        },
        (total * percent) / 100,
      );
      await page.screenshot({ path: `${directory}/sequence-${mode}-${percent}.png`, animations: "allow" });
    }
  });

  test(`inspector drawer ${mode}`, async ({ page }) => {
    test.skip(!run(), "Build review only");
    await page.emulateMedia({ reducedMotion: reduced ? "reduce" : "no-preference" });
    await mockAgents(page, "default");
    await page.goto(`/w/${WS}/b/${BOT}`);
    await page.getByText("open_ticket", { exact: true }).first().click();
    const drawer = page.locator(".wk-drawer");
    await expect(drawer).toBeVisible();
    const timing = await drawer.evaluate((element) => {
      const animation = element.getAnimations().find((item) => item instanceof CSSAnimation);
      animation?.pause();
      return { duration: Number(animation?.effect?.getTiming().duration ?? 0) };
    });
    expect(timing.duration).toBe(reduced ? duration.instant * 1000 : build.drawer.visualDuration * 1000);
    mkdirSync(directory, { recursive: true });
    for (const percent of reduced ? [100] : [0, 25, 50, 75, 100]) {
      await drawer.evaluate(
        (element, time) => {
          for (const animation of element.getAnimations()) animation.currentTime = time;
        },
        (timing.duration * percent) / 100,
      );
      await page.screenshot({ path: `${directory}/drawer-${mode}-${percent}.png`, animations: "allow" });
    }
    await page.keyboard.press("Escape");
    await expect(drawer).toHaveCount(0);
  });
}
