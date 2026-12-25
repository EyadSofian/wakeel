import { expect, type Locator, test } from "@playwright/test";
import { openPhone } from "./phone-pages";

/** Icons answer the hand (ADR-143): under the pointer one draws itself, and the page just opened lands. */
const moving = (row: Locator) =>
  row.evaluate((el) => el.getAnimations({ subtree: true }).map((a) => (a as CSSAnimation).animationName));

test("an icon draws itself under the pointer and lands when its page opens", async ({ page }) => {
  await openPhone(page, "/settings/general", 1440);
  const row = page.getByRole("navigation", { name: "Settings" }).getByRole("link", { name: "Members" });
  expect(await moving(row)).toEqual([]);
  await row.hover();
  expect(await moving(row)).toContain("wk-icon-draw");
  await row.click();
  await expect(page).toHaveURL(/settings\/members$/);
  await expect.poll(() => moving(row)).toContain("wk-icon-land");
});

test("with reduced motion the icons stay still", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openPhone(page, "/settings/general", 1440);
  const row = page.getByRole("navigation", { name: "Settings" }).getByRole("link", { name: "Members" });
  await row.hover();
  expect(await moving(row)).not.toContain("wk-icon-draw");
});
