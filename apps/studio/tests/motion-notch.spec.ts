import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, type Page, test } from "@playwright/test";
import { mockAgents, SHOT_TIME, WS } from "./agents-fixtures";

/**
 * The gliding notch (Eyad, 2026-12-13: moving between rows, the white tab must glide, not cut).
 * Records every animation frame of a move from Team to Settings and checks each one: exactly one
 * notch, never hidden, travelling one way from the old row to the new, landing on the new row to
 * the pixel. With reduced motion it must jump: no frame between the two rows. It must also start
 * in place on first load and follow the column collapsing without gliding. Frames of the move are
 * shot at 0, 25, 50, 75 and 100 % into apps/studio/.motion/notch/ for the review.
 */
const OUT = fileURLToPath(new URL("../.motion/notch", import.meta.url));

interface Frame {
  notches: number;
  hidden: boolean;
  top: number;
  rowTop: number | null;
}

async function startRecording(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as { __frames: Frame[]; __run?: number };
    w.__frames = [];
    const run = (w.__run ?? 0) + 1;
    w.__run = run;
    const tick = () => {
      if (w.__run !== run) return;
      const all = document.querySelectorAll(".wk-frame-notch");
      const notch = all[0] as HTMLElement | undefined;
      const row = document.querySelector<HTMLElement>('.wk-frame-nav [aria-current="page"]');
      w.__frames.push({
        notches: all.length,
        hidden: !notch || getComputedStyle(notch).visibility === "hidden",
        top: notch ? notch.getBoundingClientRect().top : Number.NaN,
        rowTop: row ? row.getBoundingClientRect().top : null,
      });
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
}

async function stopRecording(page: Page): Promise<Frame[]> {
  return page.evaluate(() => {
    const w = window as unknown as { __frames: Frame[]; __run?: number };
    w.__run = (w.__run ?? 0) + 1;
    return w.__frames;
  });
}

const row = (page: Page, name: "Team" | "Settings") =>
  page.getByRole("navigation", { name: /^(Studio|الاستوديو)$/ }).getByRole("link", {
    name: name === "Team" ? /^(Team|الفريق)$/ : /^(Settings|الإعدادات)$/,
  });
const expand = /^(Expand the sidebar|توسيع الشريط الجانبي)$/;
const collapse = /^(Collapse the sidebar|طي الشريط الجانبي)$/;

for (const reduced of [false, true])
  for (const dir of ["ltr", "rtl"] as const)
    for (const theme of ["light", "dark"] as const)
      for (const collapsed of [false, true]) {
        const name = `${reduced ? "reduced" : "normal"}-${dir}-${theme}-${collapsed ? "collapsed" : "expanded"}`;
        test(`notch ${name}`, async ({ page }) => {
          await page.emulateMedia({ colorScheme: theme, reducedMotion: reduced ? "reduce" : "no-preference" });
          await page.addInitScript(
            ([t, c, r]) => {
              localStorage.setItem("wakeel-studio-theme", t);
              localStorage.setItem("wakeel-studio-sidebar", c ? "collapsed" : "expanded");
              if (r) localStorage.setItem("wakeel-studio-locale", "ar");
            },
            [theme, collapsed, dir === "rtl"] as const,
          );
          // ADR-125: the grouped workspace column is taller than a 720 px window, which scrolls the
          // column to the active row: a motion of its own. 800 px keeps the notch the only thing moving.
          await page.setViewportSize({ width: 1280, height: 800 });
          await mockAgents(page, "default");
          await page.clock.setFixedTime(SHOT_TIME);

          // First load: the notch appears on its row; it never glides in from elsewhere.
          await page.addInitScript(() => {
            const w = window as unknown as { __load: { top: number; rowTop: number }[] };
            w.__load = [];
            const tick = () => {
              const notch = document.querySelector<HTMLElement>(".wk-frame-notch");
              const current = document.querySelector<HTMLElement>('.wk-frame-nav [aria-current="page"]');
              if (notch && current && getComputedStyle(notch).visibility !== "hidden")
                w.__load.push({ top: notch.getBoundingClientRect().top, rowTop: current.getBoundingClientRect().top });
              if (w.__load.length < 30) requestAnimationFrame(tick);
            };
            requestAnimationFrame(tick);
          });
          await page.goto(`/w/${WS}/settings/members`);
          await page.waitForLoadState("networkidle");
          await page.evaluate(() => document.fonts.ready);
          const load = await page.evaluate(
            () => (window as unknown as { __load: { top: number; rowTop: number }[] }).__load,
          );
          expect(load.length).toBeGreaterThan(0);
          for (const f of load) expect(Math.abs(f.top - f.rowTop), "first load starts in place").toBeLessThan(0.5);

          // Team → Settings: record every frame.
          const from = (await row(page, "Settings").boundingBox())?.y ?? 0;
          const start = (await row(page, "Team").boundingBox())?.y ?? 0;
          await startRecording(page);
          await row(page, "Settings").click();
          await page.waitForTimeout(700);
          const frames = await stopRecording(page);
          const end = frames.at(-1);

          for (const f of frames) {
            expect(f.notches, "exactly one notch").toBe(1);
            expect(f.hidden, "the notch never disappears").toBe(false);
          }
          const tops = frames.map((f) => f.top);
          // One way only: from Team down to Settings, never back, never past.
          for (let i = 1; i < tops.length; i++)
            expect(tops[i] ?? 0, "moves one way").toBeGreaterThanOrEqual((tops[i - 1] ?? 0) - 0.5);
          expect(Math.min(...tops)).toBeGreaterThanOrEqual(start - 0.5);
          expect(Math.max(...tops)).toBeLessThanOrEqual(from + 0.5);
          expect(Math.abs((end?.top ?? 0) - (end?.rowTop ?? -99)), "lands on the row").toBeLessThan(0.5);
          const between = tops.filter((t) => t > start + 1 && t < from - 1).length;
          if (reduced) expect(between, "reduced motion jumps").toBe(0);
          else expect(between, "it glides through the rows between").toBeGreaterThanOrEqual(5);

          // The column collapsing or expanding moves the notch with its row, never as a glide.
          await startRecording(page);
          await page.getByRole("button", { name: collapsed ? expand : collapse }).click();
          await page.waitForTimeout(500);
          const toggle = await stopRecording(page);
          const off = toggle.filter((f) => f.rowTop !== null && Math.abs(f.top - f.rowTop) > 0.5).length;
          expect(off, "at most a frame behind its row while the column changes").toBeLessThanOrEqual(2);
          const last = toggle.at(-1);
          expect(Math.abs((last?.top ?? 0) - (last?.rowTop ?? -99))).toBeLessThan(0.5);

          mkdirSync(OUT, { recursive: true });
          writeFileSync(
            `${OUT}/${name}.json`,
            JSON.stringify({ frames: frames.length, between, offDuringToggle: off, load: load.length }, null, 2),
          );

          // Frames of the move for the review: the notch's own transition paused at each point.
          if (!reduced) {
            await row(page, "Settings").waitFor();
            await page.getByRole("button", { name: collapsed ? collapse : expand }).click();
            await page.waitForTimeout(400);
            await row(page, "Team").click();
            await page.waitForTimeout(500);
            const nav = page.locator(".wk-frame-nav");
            const box = await nav.boundingBox();
            if (!box) throw new Error("No column");
            const clip =
              dir === "rtl"
                ? { x: box.x - 48, y: 0, width: box.width + 48, height: 720 }
                : { x: 0, y: 0, width: box.width + 48, height: 720 };
            await row(page, "Settings").click();
            for (const pct of [0, 25, 50, 75, 100]) {
              await page.evaluate((p) => {
                const notch = document.querySelector(".wk-frame-notch");
                for (const a of notch?.getAnimations() ?? []) {
                  a.pause();
                  const d = Number(a.effect?.getTiming().duration ?? 0);
                  a.currentTime = (d * p) / 100;
                }
              }, pct);
              await page.screenshot({ path: `${OUT}/${name}-${pct}.png`, clip, animations: "allow" });
            }
          }
        });
      }
