import { mkdirSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import axe from "axe-core";
import { BOT, json, mockAgents, problem, SHOT_TIME, SHOTS_DIR, SIZES, WS } from "./agents-fixtures";
import { mockCards } from "./crm-fixtures";
import {
  DATABASE_ID,
  type DatabaseMock,
  KB,
  mockDatabases,
  mockKnowledgeBase,
  ORDER_ROWS,
  PRODUCT_ROWS,
  QUERY_PROBLEM,
} from "./database-fixtures";
import { mockInbox } from "./inbox-fixtures";
import { THEMES } from "./screens";

/**
 * The two places a customer's database is read from (ADR-137): an agent's lookup card in the
 * inspector and a knowledge source, for the screenshot review (design system §8).
 */
type State = "default" | "values" | "empty" | "loading" | "error" | "rtl" | "values-rtl";
const LOOKUP =
  "select status, delivery_date\nfrom orders\nwhere order_number = :order_number\n  and customer_phone = :phone";
const PRODUCTS = "select id, title, description, price\nfrom products";
const button = (page: Page, name: RegExp) => page.getByRole("button", { name });

function answers(state: State, rows: unknown): DatabaseMock {
  const refused = (body: unknown) => ({
    status: 422,
    contentType: "application/problem+json",
    body: JSON.stringify(body),
  });
  return {
    ...(state === "empty" ? { connections: () => [] } : {}),
    ...(state === "loading" ? { tables: () => undefined, query: () => undefined } : {}),
    ...(state === "error"
      ? {
          tables: (route) => json(route, 500, problem),
          query: (route) => route.fulfill(refused(QUERY_PROBLEM)),
        }
      : { query: (route) => (state === "loading" ? undefined : json(route, 200, rows)) }),
  };
}

const settled = async (page: Page, state: State, cell: RegExp) => {
  if (state === "error") await expect(page.getByText("order_no", { exact: false }).last()).toBeVisible();
  else if (state === "loading") await expect(button(page, /^(Running the query|ننفّذ الاستعلام)$/)).toBeVisible();
  else await expect(page.getByRole("cell", { name: cell }).first()).toBeVisible();
};

async function lookup(page: Page, state: State) {
  await page.goto(`/w/${WS}/b/${BOT}`);
  const browse = button(page, /Browse cards|تصفّح البطاقات/);
  const add = button(page, /^(Add component|إضافة مكوّن)$/);
  await expect(add.or(browse).first()).toBeVisible();
  if (!(await browse.isVisible())) await add.click();
  await browse.click();
  const title = /Look up in a database|بحث في قاعدة بيانات/;
  await page.getByRole("dialog").getByRole("listitem").filter({ hasText: title }).getByRole("button").click();
  const section = page.getByRole("heading", { name: /^(App action|إجراء التطبيق)$/ });
  await expect(section).toBeVisible();
  if (state !== "empty") {
    await page.getByLabel(/^(Query|الاستعلام)$/).fill(LOOKUP);
    await page
      .getByLabel(/^(Filled by|من يملؤها)$/)
      .last()
      .selectOption("customer");
    await page
      .getByLabel(/^(What it is|ما هي)$/)
      .first()
      .fill("رقم الطلب المكتوب في الإيصال");
    await page
      .getByLabel(/(order_number)$/)
      .last()
      .fill("ORD-12");
    await page
      .getByLabel(/(phone)$/)
      .last()
      .fill("01001234567");
    await button(page, /^(Try it|جرّبه)$/).click();
    await settled(page, state, /خرج للتوصيل/);
    if (!state.startsWith("values")) {
      await button(page, /^(Show tables|عرض الجداول)$/).click();
      if (state === "default" || state === "rtl") await page.getByText("public.orders").click();
    }
  }
  // Fit the canvas and wait until it stands still, or the picture differs from run to run.
  await button(page, /^(Fit to screen|ملاءمة الشاشة)$/).click();
  // The canvas draws the last draft that saved, so a card that is not filled in yet is not on it.
  const name = state === "empty" ? "help_center" : "find_in_database";
  const node = page.locator(".react-flow__node").filter({ hasText: name });
  await expect
    .poll(async () => {
      const before = await node.boundingBox();
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      return JSON.stringify(before) === JSON.stringify(await node.boundingBox());
    })
    .toBe(true);
  const from = state.startsWith("values")
    ? page.getByText(/^(Values in the query|قيم الاستعلام)$/)
    : state === "error" || state === "loading"
      ? page.getByLabel(/^(Query|الاستعلام)$/)
      : section;
  await from.evaluate((el) => el.scrollIntoView({ block: "start" }));
}

async function source(page: Page, state: State) {
  await page.goto(`/w/${WS}/b/${BOT}/knowledge/${KB}`);
  await button(page, /Text, page or database|نص أو صفحة أو قاعدة بيانات/).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel(/^(Source type|نوع المصدر)$/).selectOption("database");
  if (state === "empty") {
    await expect(dialog.getByText(/No database is connected yet|لا توجد قاعدة بيانات مربوطة بعد/)).toBeVisible();
    return;
  }
  await dialog.getByLabel(/^(Source name|اسم المصدر)$/).fill("كتالوج الدورات");
  await dialog.getByLabel(/^(Account|الحساب)$/).selectOption(DATABASE_ID);
  await dialog.getByLabel(/^(Query|الاستعلام)$/).fill(PRODUCTS);
  await button(page, /^(Try it|جرّبه)$/).click();
  await settled(page, state, /Revit/);
  await dialog.getByLabel(/^(Source type|نوع المصدر)$/).scrollIntoViewIfNeeded();
  if (state === "loading" || state === "error")
    await button(page, /^(Try it|جرّبه|Running the query)$/).evaluate((el) => el.scrollIntoView({ block: "center" }));
  if (state.startsWith("values")) await dialog.getByLabel(/^(Most rows|أقصى عدد للصفوف)$/).scrollIntoViewIfNeeded();
}

const SHOTS = [
  {
    screen: "database-lookup",
    states: ["default", "values", "empty", "loading", "error", "rtl", "values-rtl"] as State[],
    rows: ORDER_ROWS,
    open: lookup,
  },
  {
    screen: "database-source",
    states: ["default", "values", "empty", "loading", "error", "rtl", "values-rtl"] as State[],
    rows: PRODUCT_ROWS,
    open: source,
  },
];
const only = process.env["REVIEW_SCREEN"];

for (const shot of SHOTS.filter((s) => !only || s.screen.startsWith(only))) {
  for (const theme of THEMES) {
    for (const [width, height] of SIZES) {
      for (const state of shot.states) {
        const name = `${state}-${theme}-${width}`;
        test(`${shot.screen} ${name}`, async ({ page }) => {
          await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
          await page.addInitScript((t) => localStorage.setItem("wakeel-studio-theme", t), theme);
          if (state.endsWith("rtl")) await page.addInitScript(() => localStorage.setItem("wakeel-studio-locale", "ar"));
          await page.setViewportSize({ width, height });
          await mockAgents(page, "default");
          await mockInbox(page, "default");
          await mockCards(page);
          await mockKnowledgeBase(page);
          await mockDatabases(page, answers(state, shot.rows));
          await page.clock.setFixedTime(SHOT_TIME);
          await shot.open(page, state);
          await page.evaluate(() => document.fonts.ready);
          mkdirSync(`${SHOTS_DIR}/${shot.screen}`, { recursive: true });
          await page.screenshot({ path: `${SHOTS_DIR}/${shot.screen}/${name}.png`, animations: "disabled" });
          await expect(page).toHaveScreenshot(`${shot.screen}/${name}.png`);
          await page.addScriptTag({ content: axe.source });
          const violations = await page.evaluate(async () => {
            const { axe: engine } = window as unknown as { axe: Pick<typeof axe, "run"> };
            // An open dialog is what is in use; the page behind it is dimmed and has its own review.
            const root = document.querySelector("[role=dialog]") ?? document;
            const result = await engine.run(root, { runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] });
            return result.violations
              .filter(({ impact }) => impact === "serious" || impact === "critical")
              .map(({ id, nodes }) => ({ id, selectors: nodes.map(({ target }) => target) }));
          });
          expect(violations).toEqual([]);
        });
      }
    }
  }
}
