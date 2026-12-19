import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, type Page, test } from "@playwright/test";
import { BOT, mockAgents, SHOT_TIME, WS } from "./agents-fixtures";

/**
 * ADR-092 navigation (Eyad, 2026-12-13: "the page flashes white between tabs and opens in the wrong
 * place"). Clicks through the column's pages and records every animation frame: whether the frame
 * (the column) is on the page, how opaque the content is, and where it is scrolled. A blank frame
 * is one with no column; a flash is one where the content is see-through over a missing frame.
 * Writes apps/studio/.motion/navigation/<theme>.json for the review.
 */
const OUT = fileURLToPath(new URL("../.motion/navigation", import.meta.url));

interface Sample {
  t: number;
  frame: boolean;
  nav: boolean;
  contentOpacity: number | null;
  scrollTop: number | null;
  bodyBg: string;
  navId: number | null;
}

async function record(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as { __samples: Sample[]; __run?: number };
    w.__samples = [];
    // One recorder at a time: a new run ends the one before it.
    const run = (w.__run ?? 0) + 1;
    w.__run = run;
    const tick = (t: number) => {
      if (w.__run !== run) return;
      const main = document.querySelector("main");
      w.__samples.push({
        t,
        frame: !!document.querySelector(".wk-frame"),
        nav: !!document.querySelector(".wk-frame-nav"),
        navId: (() => {
          const n = document.querySelector(".wk-frame-nav") as (Element & { __id?: number }) | null;
          if (!n) return null;
          n.__id ??= Math.random();
          return n.__id;
        })(),
        contentOpacity: main ? Number(getComputedStyle(main).opacity) : null,
        scrollTop: main ? main.scrollTop : null,
        bodyBg: getComputedStyle(document.body).backgroundColor,
      });
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
}

const STEPS: { link: RegExp; url: RegExp }[] = [
  // ADR-125: with an agent open the column shows only its pages; the way back comes first.
  { link: /^All agents$/, url: new RegExp(`/w/${WS}$`) },
  { link: /^Team$/, url: /settings\/members/ },
  { link: /^Settings$/, url: /settings\/general/ },
  { link: /^Workspaces$/, url: /agency/ },
  { link: /^Agents$/, url: new RegExp(`/w/${WS}$`) },
];

for (const theme of ["light", "dark"] as const) {
  test(`navigation keeps the frame on screen (${theme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme });
    await page.addInitScript((t) => localStorage.setItem("wakeel-studio-theme", t), theme);
    await page.setViewportSize({ width: 1440, height: 900 });
    await mockAgents(page, "default");
    // Production loads each screen's code over the network: delay every script after the first load.
    let loaded = false;
    await page.route("**/assets/*.js", async (route) => {
      if (loaded) await new Promise((r) => setTimeout(r, 300));
      await route.continue();
    });
    await page.clock.setFixedTime(SHOT_TIME);
    await page.goto(`/w/${WS}/b/${BOT}/runs`);
    await page.waitForLoadState("networkidle");
    loaded = true;
    // Scroll the content, so a page that keeps the old scroll position shows it.
    await page.locator("main").evaluate((m) => m.scrollTo(0, 400));
    const report: {
      step: string;
      blankFrames: number;
      flashFrames: number;
      frames: number;
      landedScroll: number | null;
      navKept: boolean;
    }[] = [];
    for (const step of STEPS) {
      await record(page);
      await page.getByRole("navigation", { name: "Studio" }).getByRole("link", { name: step.link }).click();
      // Frames of the first change, as soon after the click as the browser can capture them.
      if (step === STEPS[0]) {
        mkdirSync(OUT, { recursive: true });
        for (let i = 0; i < 5; i++)
          await page.screenshot({ path: `${OUT}/${theme}-frame-${i}.png`, animations: "allow" });
      }
      await expect(page).toHaveURL(step.url);
      await page.waitForLoadState("networkidle");
      await page.waitForTimeout(400);
      const samples = await page.evaluate(() => {
        const w = window as unknown as { __samples: Sample[]; __run?: number };
        w.__run = (w.__run ?? 0) + 1;
        return w.__samples;
      });
      report.push({
        step: String(step.link),
        frames: samples.length,
        blankFrames: samples.filter((s) => !s.nav).length,
        flashFrames: samples.filter((s) => !s.nav || (s.contentOpacity !== null && s.contentOpacity < 0.99)).length,
        // The column element is the same one before and after: the frame did not remount.
        navKept: samples.every((s) => s.navId === samples[0]?.navId),
        landedScroll: samples.at(-1)?.scrollTop ?? null,
      });
      await page.locator("main").evaluate((m) => m.scrollTo(0, 400));
    }
    mkdirSync(OUT, { recursive: true });
    writeFileSync(`${OUT}/${theme}.json`, JSON.stringify(report, null, 2));
    for (const r of report) {
      expect(r.blankFrames, `${r.step}: frames with no column`).toBe(0);
      expect(r.flashFrames, `${r.step}: frames with see-through content`).toBe(0);
      expect(r.landedScroll, `${r.step}: the new page opens at the top`).toBe(0);
      expect(r.navKept, `${r.step}: the column stayed the same element`).toBe(true);
    }
  });
}
