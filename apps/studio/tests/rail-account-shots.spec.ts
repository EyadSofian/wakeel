import { mkdirSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { mockAgents, SHOT_TIME, SHOTS_DIR, WS } from "./agents-fixtures";
import { THEMES } from "./screens";

/**
 * The column's brand row (Eyad, 2026-12-13) and the person's menu, which ADR-101 moved from the foot
 * of the column to the top bar. No Collapse row at the bottom: expanded, a fold button at the brand
 * row's end; collapsed, the mark turns into the expand icon on hover and unfolds the column. In the
 * bar, the theme is one icon button, the language a two-way switch, and the avatar opens the menu:
 * the person, account security, the subscription and its invoices, the Back Office for
 * administrators, and sign out last. It drops
 * below the avatar at the bar's end, top right in English and top left in Arabic, whether the
 * column is folded or not.
 */
async function open(
  page: import("@playwright/test").Page,
  opts: { theme: string; collapsed: boolean; rtl: boolean; routes?: () => Promise<unknown> },
) {
  await page.emulateMedia({ colorScheme: opts.theme as "light" | "dark", reducedMotion: "reduce" });
  await page.addInitScript(
    ([t, c, r]) => {
      localStorage.setItem("wakeel-studio-theme", t);
      // Seeded once: a reload keeps whatever the page itself stored since.
      if (localStorage.getItem("wakeel-studio-sidebar") === null)
        localStorage.setItem("wakeel-studio-sidebar", c ? "collapsed" : "expanded");
      if (r) localStorage.setItem("wakeel-studio-locale", "ar");
    },
    [opts.theme, opts.collapsed, opts.rtl] as const,
  );
  await page.setViewportSize({ width: 1280, height: 720 });
  await mockAgents(page, "default");
  // Routes added later win, so a test's own answers go after the shared mock.
  await opts.routes?.();
  await page.clock.setFixedTime(SHOT_TIME);
  await page.goto(`/w/${WS}`);
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => document.fonts.ready);
}

for (const theme of THEMES)
  for (const dir of ["ltr", "rtl"] as const)
    for (const collapsed of [false, true]) {
      const name = `menu-${collapsed ? "collapsed" : "expanded"}-${dir}-${theme}`;
      test(`account ${name}`, async ({ page }) => {
        await open(page, { theme, collapsed, rtl: dir === "rtl" });
        // The column has no person's card any more: the box is gone from it entirely.
        await expect(page.locator(".wk-frame-nav .wk-account")).toHaveCount(0);
        const trigger = page.locator(".wk-account__avatar");
        await trigger.click();
        const menu = page.getByRole("menu");
        await expect(menu).toBeVisible();
        // Shot once the menu has finished arriving, not halfway through its fade.
        await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)));
        await expect(menu.getByRole("menuitem").last()).toHaveText(dir === "rtl" ? "تسجيل الخروج" : "Sign out");
        // The panel is never clipped, and it opens on the bar's end side: right in English, left in Arabic.
        const box = await menu.boundingBox();
        if (!box) throw new Error("No menu");
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(1280);
        expect(box.y).toBeGreaterThanOrEqual(0);
        if (dir === "ltr") expect(box.x).toBeGreaterThan(640);
        else expect(box.x + box.width).toBeLessThan(640);
        mkdirSync(`${SHOTS_DIR}/account`, { recursive: true });
        const clip = { x: 0, y: 0, width: 1280, height: 460 };
        await page.screenshot({ path: `${SHOTS_DIR}/account/${name}.png`, clip });
        await expect(page).toHaveScreenshot(`account/${name}.png`, { clip });
      });
    }

test("the menu works from the keyboard", async ({ page }) => {
  await open(page, { theme: "light", collapsed: false, rtl: false });
  const trigger = page.locator(".wk-account__avatar");
  await trigger.focus();
  await page.keyboard.press("Enter");
  const items = page.getByRole("menu").locator('[role="menuitem"], [role="menuitemradio"]');
  await expect(items.first()).toBeFocused();
  await expect(items.first()).toHaveText("Account security");
  await page.keyboard.press("ArrowDown");
  await expect(items.nth(1)).toHaveText("Subscription and invoices");
  await expect(items.nth(1)).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(items.nth(2)).toHaveText("Back Office");
  await expect(items.nth(2)).toBeFocused();
  await page.keyboard.press("End");
  await expect(items.last()).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(items.first()).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toHaveCount(0);
  await expect(trigger).toBeFocused();
});

test("the theme and the language change from the top bar", async ({ page }) => {
  await open(page, { theme: "light", collapsed: false, rtl: false });
  const bar = page.getByRole("group", { name: "Theme, language and account" });
  await bar.getByRole("button", { name: "Switch to the dark theme" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(bar.getByRole("button", { name: "Switch to the light theme" })).toBeFocused();
  await bar.getByRole("button", { name: "العربية" }).click();
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(
    page.getByRole("group", { name: "المظهر واللغة والحساب" }).getByRole("button", { name: "العربية" }),
  ).toHaveAttribute("aria-pressed", "true");
});

test("no Back Office for someone who is not an administrator", async ({ page }) => {
  await open(page, {
    theme: "light",
    collapsed: false,
    rtl: false,
    routes: () =>
      page.route("**/v1/admin/me", (route) =>
        route.fulfill({
          status: 403,
          contentType: "application/problem+json",
          body: JSON.stringify({
            type: "urn:wakeelk:error:admin_forbidden",
            title: "Forbidden",
            status: 403,
            code: "admin_forbidden",
            fix: "",
          }),
        }),
      ),
  });
  await page.locator(".wk-account__avatar").click();
  await expect(page.getByRole("menuitem", { name: "Account security" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Back Office" })).toHaveCount(0);
});

test("no Collapse row; the brand folds and unfolds, and the choice is kept", async ({ page }) => {
  await open(page, { theme: "light", collapsed: false, rtl: false });
  const nav = page.locator(".wk-frame-nav");
  await expect(nav.getByText("Collapse", { exact: true })).toHaveCount(0);
  await nav.getByRole("button", { name: "Collapse the sidebar" }).click();
  await expect(nav).toHaveAttribute("data-collapsed", "true");
  const unfold = nav.getByRole("button", { name: "Expand the sidebar" });
  await expect(unfold).toBeFocused();
  await page.reload();
  await expect(nav).toHaveAttribute("data-collapsed", "true");
  await unfold.press("Enter");
  await expect(nav).not.toHaveAttribute("data-collapsed", "true");
  await expect(nav.getByRole("button", { name: "Collapse the sidebar" })).toBeFocused();
});

test("Subscription and invoices opens the workspace's Billing page", async ({ page }) => {
  await open(page, { theme: "light", collapsed: false, rtl: false });
  await page.locator(".wk-account__avatar").click();
  await page.getByRole("menuitem", { name: "Subscription and invoices" }).click();
  await expect(page).toHaveURL(new RegExp(`/w/${WS}/settings/billing$`));
  await expect(page.getByRole("menu")).toHaveCount(0);
});
