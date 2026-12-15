import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, type Page, test } from "@playwright/test";
import { type MockState, mockApi } from "./mock-api";

/**
 * `pnpm back-office:shots [--update]` (design system §8, ADR-092): every Back Office page in light and
 * dark at 1440 and 1280, with empty, loading and error where the page loads data, and an Arabic
 * state that mirrors the frame. Writes apps/back-office/.shots/<screen>/<state>-<theme>-<width>.png.
 */
const SHOTS_DIR = fileURLToPath(new URL("../.shots", import.meta.url));
const SHOT_TIME = new Date("2026-12-10T13:40:00.000Z");
type State = MockState | "rtl";
const LISTS: State[] = ["default", "empty", "loading", "error", "rtl"];
/** Suspend a person, which the mock refuses for a missing step-up, so the code dialog opens over it. */
async function askForStepUp(page: Page) {
  const suspend = page.getByRole("dialog");
  await suspend.getByRole("textbox").fill("Repeated chargebacks on this account.");
  await suspend.getByRole("button", { name: /^(Suspend account|تعليق الحساب)$/ }).click();
  await expect(page.getByRole("dialog", { name: /^(Confirm it is you|أكّد هويتك)$/ })).toBeVisible();
}

/** Scrolls the workspace page down to its Payments card, which sits below the subscription. */
async function showPayments(page: Page) {
  await page
    .getByRole("heading", { name: /^(Payments|المدفوعات)$/ })
    .evaluate((h) => h.closest("section")?.scrollIntoView({ block: "center" }));
}

const SCREENS: {
  id: string;
  route: string;
  states: State[];
  ready?: string;
  open?: RegExp;
  /** Steps after `open`, for a state that takes more than one press to reach. */
  act?: (page: Page) => Promise<void>;
}[] = [
  { id: "overview", route: "/admin/", states: LISTS },
  { id: "users", route: "/admin/users", states: LISTS },
  { id: "user", route: "/admin/users/usr_01m9jhrgda85jdpatsg9p9x001", states: ["default", "loading", "error", "rtl"] },
  { id: "user-suspended", route: "/admin/users/usr_01m9jhrgda85jdpatsg9p9x002", states: ["default", "rtl"] },
  {
    id: "user-suspend",
    route: "/admin/users/usr_01m9jhrgda85jdpatsg9p9x001",
    states: ["default", "rtl"],
    open: /^(Suspend account|تعليق الحساب)$/,
  },
  {
    id: "step-up",
    route: "/admin/users/usr_01m9jhrgda85jdpatsg9p9x001",
    states: ["default", "rtl"],
    open: /^(Suspend account|تعليق الحساب)$/,
    act: askForStepUp,
  },
  {
    id: "step-up-wrong",
    route: "/admin/users/usr_01m9jhrgda85jdpatsg9p9x001",
    states: ["default", "rtl"],
    open: /^(Suspend account|تعليق الحساب)$/,
    act: async (page) => {
      await askForStepUp(page);
      const dialog = page.getByRole("dialog", { name: /^(Confirm it is you|أكّد هويتك)$/ });
      await dialog.getByRole("textbox").fill("000000");
      await dialog.getByRole("button", { name: /^(Confirm|تأكيد)$/ }).click();
      await expect(dialog.getByText("That two-factor code is not correct")).toBeVisible();
    },
  },
  { id: "workspaces", route: "/admin/workspaces", states: LISTS },
  { id: "workspace", route: "/admin/workspaces/ws_0", states: ["default", "loading", "error", "rtl"] },
  { id: "admins", route: "/admin/admins", states: ["default", "empty", "rtl"] },
  { id: "audit", route: "/admin/audit", states: LISTS },
  {
    id: "audit-filtered",
    route: "/admin/audit",
    states: ["default", "rtl"],
    act: async (page) => {
      await page.getByRole("combobox", { name: /^(Action|الإجراء)$/ }).selectOption("user.suspend");
      await page.getByLabel(/^(From|من)$/).fill("2026-12-01");
      await page.getByLabel(/^(To|إلى)$/).fill("2026-12-31");
      await page.waitForLoadState("networkidle");
    },
  },
  {
    id: "audit-no-match",
    route: "/admin/audit",
    states: ["default", "rtl"],
    act: async (page) => {
      await page.getByRole("combobox", { name: /^(Action|الإجراء)$/ }).selectOption("plan.publish");
      await expect(
        page.getByText(/^(No entries match these filters|لا توجد سجلات تطابق عوامل التصفية هذه)$/),
      ).toBeVisible();
    },
  },
  {
    id: "audit-bad-workspace",
    route: "/admin/audit",
    states: ["default", "rtl"],
    act: async (page) => {
      await page.getByLabel(/^(Workspace id|معرّف مساحة العمل)$/).fill("ws_01m9");
      await expect(page.getByText(/ws_|26/).first()).toBeVisible();
    },
  },
  { id: "plans", route: "/admin/plans", states: LISTS },
  { id: "plan-new", route: "/admin/plans", states: ["default", "rtl"], open: /^(New plan|خطة جديدة)$/ },
  { id: "plan", route: "/admin/plans/business", states: ["default", "loading", "error", "rtl"] },
  { id: "plan-publish", route: "/admin/plans/business", states: ["default", "rtl"], open: /^(Publish|نشر)$/ },
  { id: "subscriptions", route: "/admin/subscriptions", states: LISTS },
  // p35-5: demos read as Demo, with when they end and Extend demo / End demo on the row.
  { id: "subscriptions-demos", route: "/admin/subscriptions?state=trialing", states: ["default", "empty", "rtl"] },
  {
    id: "subscriptions-extend",
    route: "/admin/subscriptions?state=trialing",
    states: ["default", "rtl"],
    open: /^(Extend the demo of Delta Foods|تمديد تجربة Delta Foods)$/,
  },
  {
    id: "subscriptions-end",
    route: "/admin/subscriptions?state=trialing",
    states: ["default", "rtl"],
    open: /^(End the demo of Delta Foods|إنهاء تجربة Delta Foods)$/,
    act: async (page) => {
      await page.getByRole("dialog").getByRole("textbox").fill("The customer asked to stop the demo.");
    },
  },
  // Payments through Polar on the workspace's page (ADR-106 amendment 10).
  { id: "workspace-demo", route: "/admin/workspaces/ws_demo", states: ["default", "rtl"], act: showPayments },
  { id: "workspace-payments", route: "/admin/workspaces/ws_0", states: ["default", "rtl"], act: showPayments },
  { id: "workspace-payments-off", route: "/admin/workspaces/ws_off", states: ["default", "rtl"], act: showPayments },
  {
    id: "workspace-payments-error",
    route: "/admin/workspaces/ws_payfail",
    states: ["default", "rtl"],
    act: async (page) => {
      // A 500 is retried twice before it is shown; shoot the problem, not the skeleton.
      await expect(page.getByText("Something went wrong on our side").first()).toBeVisible({ timeout: 10_000 });
      await showPayments(page);
    },
  },
  { id: "workspace-suspend", route: "/admin/workspaces/ws_0", states: ["default", "rtl"], open: /^(Suspend|تعليق)$/ },
];
const ONLY = process.env["REVIEW_SCREEN"];

for (const screen of SCREENS.filter((s) => !ONLY || s.id === ONLY))
  for (const theme of ["light", "dark"] as const)
    for (const [width, height] of [
      [1440, 900],
      [1280, 720],
    ] as const)
      for (const state of screen.states) {
        const name = `${state}-${theme}-${width}`;
        test(`${screen.id} ${name}`, async ({ page }) => {
          await page.addInitScript(
            ([t, rtl]) => {
              localStorage.setItem("wakeel-studio-theme", t);
              localStorage.setItem("wakeel-studio-locale", rtl ? "ar" : "en");
            },
            [theme, state === "rtl"] as const,
          );
          await page.setViewportSize({ width, height });
          await mockApi(page, state === "rtl" ? "default" : state);
          await page.clock.setFixedTime(SHOT_TIME);
          await page.goto(screen.route);
          if (state !== "loading") await page.waitForLoadState("networkidle");
          // A 500 is retried twice before it is shown; shoot the problem, not the skeleton.
          if (state === "error")
            await expect(page.getByText("Something went wrong on our side").first()).toBeVisible({ timeout: 10_000 });
          // A dialog state: press the button that opens it, then shoot the dialog over the page.
          if (screen.open !== undefined) {
            await page.getByRole("button", { name: screen.open }).first().click();
            await expect(page.getByRole("dialog")).toBeVisible();
          }
          if (screen.act !== undefined) await screen.act(page);
          await page.evaluate(() => document.fonts.ready);
          mkdirSync(`${SHOTS_DIR}/${screen.id}`, { recursive: true });
          await page.screenshot({ path: `${SHOTS_DIR}/${screen.id}/${name}.png` });
          await expect(page).toHaveScreenshot(`${screen.id}/${name}.png`);
        });
      }

/**
 * ADR-101: the operator's theme, language and menu sit at the top end of the page, as in the Studio,
 * and the column has no box at its foot. The menu drops below the avatar: top right in English, top
 * left in Arabic.
 */
if (!ONLY || ONLY === "account")
  for (const theme of ["light", "dark"] as const)
    for (const dir of ["ltr", "rtl"] as const) {
      const name = `menu-${dir}-${theme}`;
      test(`account ${name}`, async ({ page }) => {
        await page.addInitScript(
          ([t, rtl]) => {
            localStorage.setItem("wakeel-studio-theme", t);
            localStorage.setItem("wakeel-studio-locale", rtl ? "ar" : "en");
          },
          [theme, dir === "rtl"] as const,
        );
        await page.setViewportSize({ width: 1280, height: 720 });
        await mockApi(page, "default");
        await page.clock.setFixedTime(SHOT_TIME);
        await page.goto("/admin/");
        await page.waitForLoadState("networkidle");
        await page.evaluate(() => document.fonts.ready);
        await expect(page.locator(".wk-frame-nav .wk-account")).toHaveCount(0);
        await page.locator(".wk-account__avatar").click();
        const menu = page.getByRole("menu");
        await expect(menu).toBeVisible();
        await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)));
        const box = await menu.boundingBox();
        if (!box) throw new Error("No menu");
        if (dir === "ltr") expect(box.x).toBeGreaterThan(640);
        else expect(box.x + box.width).toBeLessThan(640);
        mkdirSync(`${SHOTS_DIR}/account`, { recursive: true });
        const clip = { x: 0, y: 0, width: 1280, height: 420 };
        await page.screenshot({ path: `${SHOTS_DIR}/account/${name}.png`, clip });
        await expect(page).toHaveScreenshot(`account/${name}.png`, { clip });
      });
    }

test("the operator switches theme and language from the top bar", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("wakeel-studio-theme", "light"));
  await mockApi(page, "default");
  await page.goto("/admin/");
  await page.waitForLoadState("networkidle");
  const bar = page.getByRole("group", { name: "Theme, language and account" });
  await bar.getByRole("button", { name: "Switch to the dark theme" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await bar.getByRole("button", { name: "العربية" }).click();
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
});

/**
 * ADR-103 §6: typing in a search box asks the server once, when typing pauses, not once per key.
 * The same box on the Users, Workspaces and Subscriptions lists.
 */
for (const [route, label] of [
  ["/admin/users", "Search by name or email"],
  ["/admin/workspaces", "Search by name or slug"],
  ["/admin/subscriptions", "Search by name or slug"],
] as const) {
  test(`searching ${route} sends one request after typing pauses`, async ({ page }) => {
    await mockApi(page, "default");
    const searches: string[] = [];
    page.on("request", (req) => {
      const url = new URL(req.url());
      if (url.pathname.startsWith("/v1/admin/") && url.searchParams.has("search"))
        searches.push(url.searchParams.get("search") ?? "");
    });
    await page.goto(route);
    await page.waitForLoadState("networkidle");
    const box = page.getByPlaceholder(label);
    // Faster than the pause, so every keystroke lands inside the previous one's window.
    await box.pressSequentially("oasis", { delay: 60 });
    await expect.poll(() => searches.length, { timeout: 5_000 }).toBeGreaterThan(0);
    await page.waitForTimeout(800);
    expect(searches).toEqual(["oasis"]);
    // Clearing the box goes back to the unfiltered list, without a request carrying an empty term.
    await box.fill("");
    await page.waitForTimeout(800);
    expect(searches).toEqual(["oasis"]);
  });
}

/**
 * ADR-103 §7: the audit list pages by cursor, and any filter change starts again on the first page.
 */
test("the audit list sends the last entry as the cursor, and a filter change drops it", async ({ page }) => {
  await mockApi(page, "default");
  const asked: URLSearchParams[] = [];
  page.on("request", (req) => {
    const url = new URL(req.url());
    if (url.pathname === "/v1/admin/audit") asked.push(url.searchParams);
  });
  await page.goto("/admin/audit");
  await page.waitForLoadState("networkidle");
  expect(asked.at(-1)?.has("cursor")).toBe(false);

  await page.getByRole("button", { name: "Next" }).click();
  await expect.poll(() => asked.at(-1)?.get("cursor")).toMatch(/^aal_/);
  await expect(page.getByText("Page 2")).toBeVisible();

  await page.getByRole("combobox", { name: "Action" }).selectOption("user.suspend");
  await expect.poll(() => asked.at(-1)?.get("action")).toBe("user.suspend");
  expect(asked.at(-1)?.has("cursor")).toBe(false);
  await expect(page.getByText("Page 1")).toBeVisible();

  await page.getByLabel("From").fill("2026-12-01");
  await expect.poll(() => asked.at(-1)?.get("from")).toBe("2026-12-01T00:00:00.000Z");
  await page.getByRole("button", { name: "Clear filters" }).click();
  await expect.poll(() => asked.at(-1)?.has("action")).toBe(false);
});
