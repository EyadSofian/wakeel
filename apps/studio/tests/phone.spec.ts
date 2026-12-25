import { expect, test } from "@playwright/test";
import { BOT, WS } from "./agents-fixtures";
import { OPEN_THREAD } from "./inbox-fixtures";
import { openPhone, PHONE_PAGES } from "./phone-pages";

/** The Studio and Desk on a phone (ADR-141). */

for (const [name, path] of Object.entries(PHONE_PAGES))
  test(`${name} fits a phone's width, in both directions`, async ({ page }) => {
    for (const locale of ["en", "ar"]) {
      await page.addInitScript((l) => localStorage.setItem("wakeel-studio-locale", l), locale);
      await openPhone(page, path, 360);
      // Nothing may be cut: whatever is wider than the screen must sit in something that scrolls.
      const cut = await page.evaluate(() => {
        const out: string[] = [];
        for (const el of document.querySelectorAll<HTMLElement>("button, a, input, h1, h2, textarea, select")) {
          const box = el.getBoundingClientRect();
          if (box.width <= 1 || !el.checkVisibility({ visibilityProperty: true })) continue;
          if (box.left >= -1 && box.right <= innerWidth + 1) continue;
          let up = el.parentElement;
          const scrolls = (e: HTMLElement) =>
            e.tagName !== "MAIN" && e.scrollWidth > e.clientWidth && /auto|scroll/.test(getComputedStyle(e).overflowX);
          while (up && !scrolls(up)) up = up.parentElement;
          if (!up) out.push(`${el.tagName} ${el.className} ${el.textContent?.slice(0, 30)}`);
        }
        return out;
      });
      expect(cut, locale).toEqual([]);
    }
  });

test("the bar moves between a side's pages, and More opens the rest", async ({ page }) => {
  await openPhone(page, "/tickets");
  const bar = page.getByRole("navigation", { name: "Studio", exact: true });
  await expect(bar.getByRole("link")).toHaveText([/Inbox/, "Tickets", "Tasks", "Contacts"]);
  await expect(bar.getByRole("link", { name: "Tickets" })).toHaveAttribute("aria-current", "page");
  await bar.getByRole("link", { name: "Tasks" }).click();
  await expect(page).toHaveURL(/\/tasks$/);
  const more = bar.getByRole("button", { name: "More" });
  await more.click();
  const all = page.getByRole("dialog", { name: "Oasis Store" });
  await expect(all.getByRole("link", { name: "Settings" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(all).toBeHidden();
  await expect(more).toBeFocused();
  await more.click();
  await all.getByRole("link", { name: "Deals" }).click();
  await expect(page).toHaveURL(/\/deals$/);
  await expect(all).toBeHidden();
  await more.click();
  await all.getByRole("link", { name: "Studio" }).click();
  await expect(page).toHaveURL(new RegExp(`/w/${WS}$`));
  await expect(bar.getByRole("link")).toHaveText(["Agents", "Usage", "Integrations", "Team"]);
});

test("a conversation takes the screen: read, see the customer, go back", async ({ page }) => {
  await openPhone(page, "/inbox");
  await page.locator(".wk-thread-row").first().click();
  await expect(page).toHaveURL(new RegExp(`thread=${OPEN_THREAD}`));
  const thread = page.getByRole("region", { name: "Conversation", exact: true });
  await expect(thread.getByRole("heading", { name: "مي عبد الله" })).toBeVisible();
  await thread.getByRole("textbox").fill("وصلت الشحنة؟");
  const send = thread.getByRole("button", { name: "Send", exact: true });
  await expect(send).toBeEnabled();
  await expect(send).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole("button", { name: "More", exact: true })).toHaveCount(0);
  await thread.getByRole("button", { name: "Show the contact" }).click();
  const contact = page.getByRole("dialog", { name: "Details" });
  await expect(contact.getByRole("heading", { name: "مي عبد الله" })).toBeVisible();
  await page.keyboard.press("Escape");
  await thread.getByRole("button", { name: /back/i }).click();
  await expect(page.locator(".wk-thread-row").first()).toBeVisible();
  await expect(page.getByRole("button", { name: "More", exact: true })).toBeVisible();
});

test("a ticket is opened, taken care of and closed again", async ({ page }) => {
  await openPhone(page, "/tickets");
  await page
    .getByRole("table", { name: "Tickets" })
    .getByText(/ORD-2026-45123/)
    .click();
  const ticket = page.getByRole("dialog", { name: /Ticket 42/ });
  await expect(ticket).toBeInViewport({ ratio: 1 });
  await ticket.getByRole("button", { name: "Solve" }).click();
  await expect(page.getByRole("dialog").last().getByRole("textbox")).toBeInViewport();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("an agent is followed and tried from a phone", async ({ page }) => {
  await openPhone(page, `/b/${BOT}`);
  await expect(page.getByRole("textbox", { name: "Name" })).toBeVisible();
  await page.getByRole("button", { name: "Test", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/b/${BOT}/test$`));
  await expect(page.getByRole("textbox")).toBeInViewport();
  await page.getByRole("link", { name: "Watch" }).click();
  await page.getByRole("row").nth(1).getByRole("button").first().click();
  const record = page.locator("aside.wk-pane-end");
  await expect(record).toBeInViewport({ ratio: 1 });
  await record.getByRole("button", { name: "Close" }).click();
  await expect(record).toHaveCount(0);
});

test("a wider window has the column and no bar", async ({ page }) => {
  await openPhone(page, "/tickets", 768);
  await expect(page.locator(".wk-frame-nav")).toBeVisible();
  await expect(page.locator(".wk-phone-bar")).toHaveCount(0);
  await page.setViewportSize({ width: 767, height: 844 });
  await expect(page.locator(".wk-phone-bar")).toBeVisible();
});
