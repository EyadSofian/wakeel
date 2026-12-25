import { mkdirSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import axe from "axe-core";
import { SHOTS_DIR } from "./agents-fixtures";
import { openPhone, PHONE_PAGES } from "./phone-pages";
import { THEMES } from "./screens";

/** Every phone page (ADR-141) for the picture review: light, dark, and Arabic. */
const more = (page: Page) => page.getByRole("button", { name: /^(More|المزيد)$/ }).click();
const SCREENS: [string, string, ((page: Page) => Promise<void>)?][] = [
  ...Object.entries(PHONE_PAGES).map(([name, path]): [string, string] => [name, path]),
  ["more", "/inbox", more],
  ["agent-list", "", (page) => page.getByRole("radio", { name: /^(Agents|الوكلاء)$/ }).click()],
  ["contact", PHONE_PAGES.thread, (page) => page.getByRole("button", { name: /^(Show the contact|إظهار)/ }).click()],
  ["conversation", PHONE_PAGES.conversations, (page) => page.getByRole("button", { name: /مي عبد الله/ }).click()],
];

for (const [screen, path, prepare] of SCREENS)
  for (const theme of THEMES)
    for (const state of ["default", "rtl"]) {
      const name = `${state}-${theme}-390`;
      test(`phone-${screen} ${name}`, async ({ page }) => {
        await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
        await page.addInitScript((t) => localStorage.setItem("wakeel-studio-theme", t), theme);
        if (state === "rtl") await page.addInitScript(() => localStorage.setItem("wakeel-studio-locale", "ar"));
        await openPhone(page, path);
        await prepare?.(page);
        await page.evaluate(() => document.fonts.ready);
        // Colours still fading would be measured halfway.
        await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== "running"));
        await page.evaluate(axe.source);
        const found = await page.evaluate(async () => {
          const r = await (window as unknown as { axe: typeof axe }).axe.run(document, {
            runOnly: ["wcag2a", "wcag2aa"],
          });
          return r.violations.map(
            (v) => `${v.id}: ${v.nodes.map((n) => `${n.target.join(" ")} ${n.any[0]?.message}`).join(", ")}`,
          );
        });
        mkdirSync(`${SHOTS_DIR}/phone-${screen}`, { recursive: true });
        await page.screenshot({ path: `${SHOTS_DIR}/phone-${screen}/${name}.png` });
        expect(found).toEqual([]);
        await expect(page).toHaveScreenshot(`phone-${screen}-${name}.png`);
      });
    }
