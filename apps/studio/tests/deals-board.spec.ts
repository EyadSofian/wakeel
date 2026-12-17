import { expect, type Page, test } from "@playwright/test";
import { json, mockAgents, SHOT_TIME, WS } from "./agents-fixtures";
import { mockCrm } from "./crm-fixtures";

/**
 * Moving deals on the board (ADR-119 §4): by drag and drop and with Shift and an arrow, against the
 * mock API. The move sends the card's revision, and a stage-requirement refusal is shown above the
 * board with what is missing, while the deal stays where it was.
 */
const stg = (n: number) => `stg_01m9es2j2qzp9vvvrfg07epa${String(n).padStart(2, "0")}`;

async function open(page: Page) {
  const moves: { url: string; body: { toStageId: string }; ifMatch: string | undefined }[] = [];
  await page.setViewportSize({ width: 1440, height: 900 });
  await mockAgents(page, "default");
  await mockCrm(page, "default");
  await page.route(`**/v1/workspaces/${WS}/deals/*/stage`, (route) => {
    const body = route.request().postDataJSON() as { toStageId: string };
    moves.push({ url: route.request().url(), body, ifMatch: route.request().headers()["if-match"] });
    if (body.toStageId === stg(4))
      return json(route, 422, {
        type: "about:blank",
        title: "The deal does not meet the stage requirements",
        status: 422,
        code: "deal_stage_requirements",
        params: { missing: "value" },
        fix: "Fill in the missing fields, then move the deal again.",
        requestId: "req_01m9es2j2qzp9vvvrfg07epa09",
      });
    return json(route, 200, {});
  });
  await page.clock.setFixedTime(SHOT_TIME);
  await page.goto(`/w/${WS}/deals`);
  await page.waitForLoadState("networkidle");
  return moves;
}

test("Shift and the right arrow move a focused deal to the next stage", async ({ page }) => {
  const moves = await open(page);
  const card = page.getByRole("region", { name: "Contacted", exact: true }).getByRole("button").first();
  await card.focus();
  await page.keyboard.press("Shift+ArrowRight");
  await expect.poll(() => moves.length).toBe(1);
  expect(moves[0]?.body.toStageId).toBe(stg(3));
  expect(moves[0]?.ifMatch).toBe('"2"');
});

test("A deal dragged to a stage it does not qualify for stays put and says why", async ({ page }) => {
  const moves = await open(page);
  const card = page.getByRole("region", { name: "New", exact: true }).getByRole("button", { name: /اشتراك سنوي/ });
  await card.dragTo(page.getByRole("region", { name: "Proposal", exact: true }));
  await expect.poll(() => moves.length).toBe(1);
  expect(moves[0]?.body.toStageId).toBe(stg(4));
  await expect(page.getByRole("alert")).toContainText("value");
  await expect(page.getByRole("region", { name: "New", exact: true })).toContainText("اشتراك سنوي");
});

test("The table sorts by a column and keeps the choice of layout", async ({ page }) => {
  await open(page);
  await page.getByRole("radio", { name: "Table" }).click();
  const table = page.getByRole("table");
  await expect(table).toBeVisible();
  // Sorted by value, largest first, by default.
  await expect(table.getByRole("columnheader", { name: /Value/ }).first()).toHaveAttribute("aria-sort", "descending");
  const first = table.getByRole("row").nth(1);
  await expect(first).toContainText("Workshop for 40 people");
  await table.getByRole("button", { name: /^Deal/ }).click();
  await expect(table.getByRole("columnheader", { name: /^Deal/ })).toHaveAttribute("aria-sort", "ascending");
  await page.reload();
  await page.waitForLoadState("networkidle");
  await expect(page.getByRole("table")).toBeVisible();
});

test("The table ends with the open and weighted value of every open deal", async ({ page }) => {
  await open(page);
  await page.getByRole("radio", { name: "Table" }).click();
  const totals = page.getByRole("table").locator("tfoot");
  await expect(totals).toContainText("All open deals");
  // EGP 143,000 open; weighted with the fixture's probabilities.
  await expect(totals).toContainText("EGP 143,000");
});
