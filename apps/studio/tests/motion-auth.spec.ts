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

/*
 * ADR-100 channel marquee. Frames across one lap, with every animation paused at the same moment
 * and the shot clipped to the strip. The copy lands where the first row began, so the last frame of
 * a lap leads straight into the first (the seam check below).
 */
const LAP_MS = 32_000;
const MARQUEE_MOMENTS = [0, 4000, 8000, 16_000, 24_000, LAP_MS - 40];

async function seek(page: import("@playwright/test").Page, ms: number): Promise<void> {
  await page.evaluate((t) => {
    for (const a of document.getAnimations()) {
      // Entrances and one-off climbs end where they rest; the loops stop at the moment asked for.
      if ((a.effect?.getTiming().iterations ?? 1) !== Number.POSITIVE_INFINITY) a.finish();
      else {
        a.pause();
        a.currentTime = t;
      }
    }
  }, ms);
}

for (const dir of ["ltr", "rtl"] as const)
  test(`marquee lap ${dir}`, async ({ page }) => {
    if (dir === "rtl") await page.addInitScript(() => localStorage.setItem("wakeel-studio-locale", "ar"));
    await page.setViewportSize({ width: 1440, height: 900 });
    await mockApi(page, "signed-out");
    await page.goto("/sign-up");
    const strip = page.locator(".wk-marquee__viewport");
    await expect(strip).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    mkdirSync(OUT, { recursive: true });
    const shots: Buffer[] = [];
    for (const ms of MARQUEE_MOMENTS) {
      await seek(page, ms);
      shots.push(
        await strip.screenshot({
          path: `${OUT}/marquee-${dir}-${String(ms).padStart(5, "0")}.png`,
          animations: "allow",
        }),
      );
    }
    /*
     * Seamless: the track slides 50% of its width per lap, so the copy must begin exactly half the
     * track's width from where the first row begins (each row carries its trailing gap). Then the
     * last frame of a lap and the first are one pixel step apart, never a jump.
     */
    const geometry = await page.locator(".wk-marquee__track").evaluate((el) => {
      const [first, copy] = [...el.children].map((c) => c.getBoundingClientRect());
      const track = el.getBoundingClientRect();
      return { step: Math.abs((copy?.left ?? 0) - (first?.left ?? 0)), half: track.width / 2 };
    });
    expect(geometry.step).toBeCloseTo(geometry.half, 1);
    expect(shots).toHaveLength(MARQUEE_MOMENTS.length);
    // It moves toward the inline start: left in English, right in Arabic.
    await seek(page, LAP_MS / 4);
    const offset = await page.locator(".wk-marquee__track").evaluate((el) => getComputedStyle(el).translate);
    const px = Number.parseFloat(offset);
    expect(dir === "ltr" ? px < 0 : px > 0).toBe(true);
  });

test("the marquee stops under the pointer, with focus inside, and from its button", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mockApi(page, "signed-out");
  await page.goto("/sign-in");
  const track = page.locator(".wk-marquee__track");
  const state = () => track.evaluate((el) => getComputedStyle(el).animationPlayState);
  await expect.poll(state).toBe("running");

  await page.locator(".wk-marquee__viewport").hover();
  await expect.poll(state).toBe("paused");
  await page.mouse.move(0, 0);
  await expect.poll(state).toBe("running");

  const toggle = page.getByRole("button", { name: "Pause the logos" });
  await toggle.focus();
  await expect.poll(state).toBe("paused");
  await toggle.press("Enter");
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await toggle.blur();
  await expect.poll(state).toBe("paused");
  await toggle.click();
  await toggle.blur();
  await page.mouse.move(0, 0);
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await expect.poll(state).toBe("running");
});

test("the marquee names each channel once to assistive technology", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mockApi(page, "signed-out");
  await page.goto("/sign-in");
  const region = page.getByRole("region", { name: "Connects with" });
  const items = region.getByRole("listitem");
  await expect(items).toHaveText([
    "WhatsApp",
    "Instagram",
    "Messenger",
    "Telegram",
    "Website chat",
    "Viber",
    "Chatwoot",
  ]);
});

test("with reduced motion the marquee is one still row", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 1440, height: 900 });
  await mockApi(page, "signed-out");
  await page.goto("/sign-in");
  await expect(page.locator(".wk-marquee__row").first()).toBeVisible();
  await expect(page.locator('.wk-marquee__row[aria-hidden="true"]')).toBeHidden();
  await expect(page.locator(".wk-marquee__toggle")).toBeHidden();
  expect(await page.locator(".wk-marquee__track").evaluate((el) => getComputedStyle(el).animationName)).toBe("none");
});

test("from 900 px only the form column scrolls, by wheel and by keyboard", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await mockApi(page, "signed-out");
  await page.goto("/sign-up");
  const form = page.locator(".wk-signin__form");
  const panel = page.locator(".wk-signin__brand");
  await expect(panel.locator(".wk-marquee")).toBeVisible();
  const where = () =>
    page.evaluate(() => ({
      page: window.scrollY,
      form: document.querySelector(".wk-signin__form")?.scrollTop ?? -1,
      panelTop: Math.round(document.querySelector(".wk-signin__brand")?.getBoundingClientRect().top ?? -1),
    }));
  const start = await where();
  expect(start.form).toBe(0);

  // A wheel over the panel moves nothing: the panel does not scroll and the page cannot.
  await panel.hover();
  await page.mouse.wheel(0, 600);
  await expect.poll(where).toEqual(start);

  // A wheel over the form scrolls the form, and the panel stays where it was.
  await form.hover({ position: { x: 20, y: 300 } });
  await page.mouse.wheel(0, 300);
  await expect.poll(async () => (await where()).form).toBeGreaterThan(0);
  expect((await where()).page).toBe(0);
  expect((await where()).panelTop).toBe(start.panelTop);

  // Keyboard: back to the top, click the column's empty margin, then Page Down scrolls it.
  await form.evaluate((el) => el.scrollTo(0, 0));
  await form.click({ position: { x: 8, y: 400 } });
  await page.keyboard.press("PageDown");
  await expect.poll(async () => (await where()).form).toBeGreaterThan(0);

  // Tabbing to a field under the fold brings it into view inside the column.
  await form.evaluate((el) => el.scrollTo(0, 0));
  await page.getByLabel("Confirm password", { exact: true }).focus();
  await expect(page.getByLabel("Confirm password", { exact: true })).toBeInViewport();
  expect((await where()).page).toBe(0);
});
