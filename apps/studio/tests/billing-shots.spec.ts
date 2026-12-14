import { mkdirSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import { SHOT_TIME, SHOTS_DIR, SIZES, WS } from "./agents-fixtures";
import { type BillingScenario, type BillingState, CHECKOUT_RETURN, mockBilling } from "./billing-fixtures";
import { mockApi } from "./mock-api";
import { say } from "./say";
import { THEMES } from "./screens";

/**
 * Settings → Billing (ADR-106) for the screenshot review (design system §8): light and dark at both
 * desktop sizes, the loading, error and empty states, `rtl` (the Arabic interface over Arabic and
 * mixed plan copy), and one shot per thing the screen must say: an owner or not, payments on or
 * off, paid through Polar or arranged by our team, and the return from Polar's checkout.
 */

type ShotState = BillingState | "rtl";

interface Shot {
  screen: string;
  scenario: BillingScenario;
  states: ShotState[];
  query?: string;
  prepare?: (page: Page, state: ShotState) => Promise<void>;
}

const ROUTE = `/w/${WS}/settings/billing`;

/** The Business plan's button, in the page's language (the Arabic catalogue names it too). */
const chooseBusiness = async (page: Page) => {
  const arabic = (await page.evaluate(() => document.documentElement.lang)) === "ar";
  return page.getByRole("button", {
    name: await say(page, "billing.choose", { name: arabic ? "الأعمال" : "Business" }),
  });
};

const SHOTS: Shot[] = [
  {
    // An owner with nothing paid yet: the plans and a way to choose one.
    screen: "billing",
    scenario: "unpaid",
    states: ["default", "empty", "loading", "error", "rtl"],
    prepare: async (page, state) => {
      if (state === "error")
        await expect(page.getByText("Something went wrong on our side")).toBeVisible({ timeout: 10_000 });
    },
  },
  {
    // Keyboard: a plan's button holds the focus ring.
    screen: "billing-focus",
    scenario: "unpaid",
    states: ["default"],
    prepare: async (page) => {
      await (await chooseBusiness(page)).focus();
      await page.keyboard.press("Shift+Tab");
      await page.keyboard.press("Tab");
    },
  },
  {
    // Yearly: a saving, a plan sold monthly only, and a yearly quote with a contact link.
    screen: "billing-yearly",
    scenario: "yearly-mix",
    states: ["default", "rtl"],
    prepare: async (page) => {
      await page.getByRole("button", { name: await say(page, "billing.period.annual") }).click();
      await page.mouse.move(0, 0);
    },
  },
  {
    // A builder or viewer: the plans, and who can pay for them.
    screen: "billing-viewer",
    scenario: "viewer",
    states: ["default", "rtl"],
  },
  {
    // Payments are off on this deployment: every button is off and the note says what to do.
    screen: "billing-not-configured",
    scenario: "not-configured",
    states: ["default", "rtl"],
  },
  {
    // Paying through Polar: the plan, its renewal and one way to manage it; nothing to buy.
    screen: "billing-polar",
    scenario: "polar",
    states: ["default", "rtl"],
  },
  {
    // Cancelled in Polar's portal, running to the end of the paid year: "Cancels on" and the date.
    screen: "billing-polar-ending",
    scenario: "polar-ending",
    states: ["default", "rtl"],
  },
  {
    // A Polar plan that has ended: said plainly, and its payments and invoices stay readable.
    screen: "billing-polar-ended",
    scenario: "polar-ended",
    states: ["default", "rtl"],
  },
  {
    // A running demo: its plan, "Demo", when it ends and how long is left; the plans stay buyable.
    screen: "billing-demo",
    scenario: "demo",
    states: ["default", "rtl"],
  },
  {
    // A plan our team arranged: shown, and paying online replaces it.
    screen: "billing-manual",
    scenario: "manual",
    states: ["default", "rtl"],
  },
  {
    // Back from Polar before the webhook: a calm wait.
    screen: "billing-checkout-waiting",
    scenario: "checkout-waiting",
    query: CHECKOUT_RETURN,
    states: ["default", "rtl"],
  },
  {
    // Back from Polar after the webhook: the api says Polar, and the address drops the checkout.
    // Polar lists no paid order from today yet, so the invoice "will appear here in a moment".
    screen: "billing-checkout-done",
    scenario: "checkout-done",
    query: CHECKOUT_RETURN,
    states: ["default", "rtl"],
    prepare: async (page) => {
      await expect(page).toHaveURL(new RegExp(`${ROUTE}$`));
      await expect(page.getByText(await say(page, "billing.invoiceReady.soon"))).toBeVisible();
    },
  },
  {
    // Back from Polar, and the order just paid is listed: its invoice, one click away.
    screen: "billing-checkout-invoice",
    scenario: "checkout-invoice",
    query: CHECKOUT_RETURN,
    states: ["default", "rtl"],
    prepare: async (page) => {
      await expect(page).toHaveURL(new RegExp(`${ROUTE}$`));
      const ready = page.getByRole("status").filter({ hasText: await say(page, "billing.invoiceReady.title") });
      await expect(ready).toBeVisible();
      // Wakeelk's own PDF for the newest order, same origin, downloaded rather than opened.
      const link = ready.getByRole("link", { name: await say(page, "billing.payments.download"), exact: false });
      await expect(link).toHaveAttribute("href", `/v1/workspaces/${WS}/billing/orders/ord_shot_0006/invoice.pdf`);
      await expect(link).toHaveAttribute("download", "");
    },
  },
  {
    // A minute without the webhook: say so, and who to write to.
    screen: "billing-checkout-late",
    scenario: "checkout-late",
    query: CHECKOUT_RETURN,
    states: ["default"],
    prepare: async (page) => {
      await page.clock.runFor(65_000);
      await expect(page.getByText(await say(page, "billing.checkout.lateTitle"))).toBeVisible();
      await expect(page).toHaveURL(new RegExp(`${ROUTE}$`));
    },
  },
  {
    // The payment provider failed to open a checkout: what happened and what to do, in either language.
    screen: "billing-checkout-failed",
    scenario: "checkout-failed",
    states: ["default", "rtl"],
    prepare: async (page) => {
      await (await chooseBusiness(page)).click();
      await expect(page.getByRole("alert")).toBeVisible();
      await page.mouse.move(0, 0);
    },
  },
  {
    // Payments under a Polar plan, scrolled to the table: one row per state, the refund under its amount.
    screen: "billing-payments",
    scenario: "polar",
    states: ["default", "rtl"],
    prepare: async (page) => {
      await showPayments(page);
    },
  },
  {
    // A Polar plan with no orders yet.
    screen: "billing-payments-empty",
    scenario: "payments-empty",
    states: ["default", "rtl"],
    prepare: async (page) => {
      await showPayments(page);
    },
  },
  {
    // The orders have not answered: the table's shape.
    screen: "billing-payments-loading",
    scenario: "payments-loading",
    states: ["default"],
    prepare: async (page) => {
      await showPayments(page);
    },
  },
  {
    // The orders read failed: the api's title and fix where the table would be.
    screen: "billing-payments-error",
    scenario: "payments-error",
    states: ["default"],
    prepare: async (page) => {
      await expect(page.getByRole("alert")).toBeVisible({ timeout: 10_000 });
      await showPayments(page);
    },
  },
  {
    // Polar is still preparing an invoice: the fix on that row, in either language.
    screen: "billing-invoice-pending",
    scenario: "invoice-pending",
    states: ["default", "rtl"],
    prepare: async (page) => {
      await showPayments(page);
      await page
        .getByRole("button", { name: await say(page, "billing.payments.polarInvoice"), exact: false })
        .first()
        .click();
      await expect(page.getByRole("alert")).toBeVisible();
      await page.mouse.move(0, 0);
    },
  },
];

/** Brings the Payments section to the top of the scrolling page. */
const showPayments = async (page: Page) => {
  const heading = page.getByRole("heading", { name: await say(page, "billing.payments.title") });
  await heading.evaluate((el) => el.scrollIntoView({ block: "start" }));
};

const only = process.env["REVIEW_SCREEN"];

for (const shot of SHOTS.filter((s) => !only || s.screen.startsWith(only))) {
  for (const theme of THEMES) {
    for (const [width, height] of SIZES) {
      for (const state of shot.states) {
        const name = `${state}-${theme}-${width}`;
        test(`${shot.screen} ${name}`, async ({ page }) => {
          const rtl = state === "rtl";
          await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
          await page.addInitScript((t) => localStorage.setItem("wakeel-studio-theme", t), theme);
          if (rtl) await page.addInitScript(() => localStorage.setItem("wakeel-studio-locale", "ar"));
          await page.setViewportSize({ width, height });
          await mockApi(page, rtl ? "rtl" : "default");
          await mockBilling(page, shot.scenario, rtl ? "default" : state, rtl);
          // The late return needs time to pass; every other shot stands still.
          if (shot.scenario === "checkout-late") await page.clock.install({ time: SHOT_TIME });
          else await page.clock.setFixedTime(SHOT_TIME);
          await page.goto(`${ROUTE}${shot.query ?? ""}`);
          // A request that never answers keeps the network busy, so those shots wait for the heading.
          if (state !== "loading" && shot.scenario !== "payments-loading") await page.waitForLoadState("networkidle");
          else await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
          await page.evaluate(() => document.fonts.ready);
          await shot.prepare?.(page, state);
          mkdirSync(`${SHOTS_DIR}/${shot.screen}`, { recursive: true });
          await page.screenshot({ path: `${SHOTS_DIR}/${shot.screen}/${name}.png` });
          await expect(page).toHaveScreenshot(`${shot.screen}/${name}.png`);
        });
      }
    }
  }
}
