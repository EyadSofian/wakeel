import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { mockApi } from "./mock-api";

/**
 * ADR-095 sign-in and sign-up motion, for the motion review. Every running animation is paused and
 * set to the same moment, then the brand panel is shot: the dashboard card and its parts floating in
 * one after another, the floating card arriving and bobbing, the pages-read counter climbing. The
 * password meter is shot at each band while a password is typed. With reduced motion nothing
 * animates and the panel is already in place. Writes apps/studio/.motion/auth/.
 */
const OUT = fileURLToPath(new URL("../.motion/auth", import.meta.url));
const MOMENTS = [0, 120, 260, 420, 700, 1400, 2600, 4200];

for (const screen of ["sign-in", "sign-up"] as const)
  for (const dir of ["ltr", "rtl"] as const)
    for (const theme of ["light", "dark"] as const) {
      test(`${screen} panel ${dir} ${theme}`, async ({ page }) => {
        await page.addInitScript(
          ([t, r]) => {
            localStorage.setItem("wakeel-studio-theme", t);
            if (r) localStorage.setItem("wakeel-studio-locale", "ar");
          },
          [theme, dir === "rtl"] as const,
        );
        await page.setViewportSize({ width: 1440, height: 900 });
        await mockApi(page, "signed-out");
        await page.goto(`/${screen}`);
        const panel = page.locator(".wk-signin__brand");
        await expect(panel.locator(".wk-show__dash")).toBeVisible();
        await page.evaluate(() => document.fonts.ready);
        mkdirSync(OUT, { recursive: true });
        // A page shot clipped to the panel: an element shot of a sticky panel on a long page
        // scrolls the page and captures a stale frame.
        const box = await panel.boundingBox();
        if (!box) throw new Error("No brand panel");
        for (const ms of MOMENTS) {
          await page.evaluate((t) => {
            for (const a of document.getAnimations()) {
              a.pause();
              const delay = Number(a.effect?.getTiming().delay ?? 0);
              a.currentTime = Math.max(0, t - delay) + delay;
            }
          }, ms);
          await page.screenshot({
            path: `${OUT}/${screen}-${dir}-${theme}-${String(ms).padStart(4, "0")}.png`,
            clip: box,
            animations: "allow",
          });
        }
      });
    }

test("the meter moves from weak to strong as a password is typed", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mockApi(page, "signed-out");
  await page.goto("/sign-up");
  const field = page.getByLabel("Password", { exact: true });
  const meter = page.getByRole("meter", { name: "Password strength" });
  mkdirSync(OUT, { recursive: true });
  for (const [value, band] of [
    ["kitch", "Too short"],
    ["kitchens", "Weak"],
    ["kitchen tables", "Fair"],
    ["Kitchen tables 9", "Good"],
    ["Kitchen tables, 9 chairs", "Strong"],
  ] as const) {
    await field.fill(value);
    await expect(meter).toHaveAttribute("aria-valuetext", band);
    await page.waitForTimeout(300);
    await field
      .locator("xpath=ancestor::form")
      .screenshot({ path: `${OUT}/meter-${band.toLowerCase().replace(" ", "-")}.png` });
  }
});

test("with reduced motion the panel is in place at once", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await mockApi(page, "signed-out");
  await page.goto("/sign-in");
  await expect(page.locator(".wk-show__dash")).toBeVisible();
  const running = await page.evaluate(() => document.getAnimations().filter((a) => a.playState === "running").length);
  expect(running).toBe(0);
});
