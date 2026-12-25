import { expect, type Page, test } from "@playwright/test";
import { BOT } from "./agents-fixtures";
import { openPhone, PHONE_PAGES } from "./phone-pages";

/** Text keeps a readable line at every window width (ADR-142): no words stacked in a sliver, no cut title. */
const PAGES = {
  ...PHONE_PAGES,
  versions: `/b/${BOT}/versions`,
  knowledge: `/b/${BOT}/knowledge`,
  "web-chat": `/b/${BOT}/web-chat`,
  connections: `/b/${BOT}/connections`,
  pipelines: "/pipelines",
};
const WIDTHS = [360, 600, 820, 1024, 1280, 1440];

const badText = (page: Page) =>
  page.evaluate(() => {
    const out: string[] = [];
    for (const el of document.querySelectorAll<HTMLElement>("body *")) {
      if (el.closest("svg, textarea, select, .sr-only")) continue;
      if (!el.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
      const own = [...el.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim());
      if (own.length === 0) continue;
      const text = own.map((n) => n.textContent?.trim()).join(" ");
      const lines = new Set(
        own.flatMap((n) => {
          const range = document.createRange();
          range.selectNodeContents(n);
          return [...range.getClientRects()].filter((r) => r.width > 1).map((r) => Math.round(r.top / 6));
        }),
      ).size;
      if (lines >= 3 && text.length / lines < 12) out.push(`${lines} lines: ${text.slice(0, 50)}`);
      if (el.matches("h1") && el.scrollWidth > el.clientWidth + 1) out.push(`cut title: ${text}`);
    }
    return out;
  });

for (const [name, path] of Object.entries(PAGES))
  for (const locale of ["en", "ar"])
    test(`${name} reads in lines, not in stacks (${locale})`, async ({ page }) => {
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.addInitScript((l) => localStorage.setItem("wakeel-studio-locale", l), locale);
      await openPhone(page, path);
      for (const width of WIDTHS) {
        await page.setViewportSize({ width, height: 900 });
        // Polled: the panes and the column settle a frame or two after the window changes.
        await expect.poll(() => badText(page), { message: `at ${width} px`, timeout: 3000 }).toEqual([]);
      }
    });

test("in a row the name leads and its facts step back", async ({ page }) => {
  await openPhone(page, "/contacts", 1280);
  const cells = page.getByRole("row").nth(1).getByRole("cell");
  const style = (n: number) =>
    cells.nth(n).evaluate((el) => {
      const s = getComputedStyle(el);
      return { weight: s.fontWeight, colour: s.color };
    });
  const [first, second] = [await style(0), await style(1)];
  expect([first.weight, second.weight]).toEqual(["500", "400"]);
  expect(first.colour).not.toBe(second.colour);
});

test("beside its list, an open conversation keeps the customer's whole name", async ({ page }) => {
  await openPhone(page, PHONE_PAGES.thread, 1280);
  const name = page.locator(".wk-thread-head__name");
  await expect(name).toBeVisible();
  for (const width of [768, 1024, 1280, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await expect.poll(() => name.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  }
});
