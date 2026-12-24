import { expect, type Page, test } from "@playwright/test";
import { json, mockAgents, SHOT_TIME, WS } from "./agents-fixtures";
import { DEALS, mockCrm, OPEN_DEAL } from "./crm-fixtures";

/**
 * Editing a deal in its sheet (ADR-115 §2), against a mock that saves: the close date a late stage
 * asks for can be entered, the currency is chosen, and saving one part keeps what is typed in another.
 */
async function open(page: Page) {
  const saved: { path: string; body: Record<string, unknown>; ifMatch: string | undefined }[] = [];
  let deal: Record<string, unknown> = { ...DEALS[0] };
  await page.setViewportSize({ width: 1440, height: 900 });
  await mockAgents(page, "default");
  await mockCrm(page, "default");
  const url = `**/v1/workspaces/${WS}/deals/${OPEN_DEAL}`;
  await page.route(url, (route) => json(route, 200, deal));
  await page.route(`${url}/{details,next-step}`, (route) => {
    const body = route.request().postDataJSON() as Record<string, unknown>;
    const path = route.request().url().split("/").pop() ?? "";
    saved.push({ path, body, ifMatch: route.request().headers()["if-match"] });
    const { dueAt, ...rest } = body;
    deal = { ...deal, ...rest, ...(dueAt ? { nextStepDueAt: dueAt } : {}), revision: Number(deal["revision"]) + 1 };
    return json(route, 200, deal);
  });
  await page.clock.setFixedTime(SHOT_TIME);
  await page.goto(`/w/${WS}/deals?deal=${OPEN_DEAL}`);
  const sheet = page.getByRole("dialog");
  await expect(sheet.getByLabel("Amount")).toBeVisible();
  return { saved, sheet };
}

test("The value, its currency and the expected close date are saved together", async ({ page }) => {
  const { saved, sheet } = await open(page);
  await sheet.getByLabel("Amount").fill("50000");
  await sheet.getByLabel("Currency").selectOption("SAR");
  await sheet.getByLabel("Expected close date").fill("2026-12-30");
  await sheet.getByRole("button", { name: "Save value and date" }).click();
  await expect.poll(() => saved.length).toBe(1);
  expect(saved[0]).toMatchObject({
    path: "details",
    body: { value: { amountMinor: 5_000_000, currency: "SAR" }, expectedCloseOn: "2026-12-30" },
  });
});

test("Saving the value keeps the next step that is still being typed, and both can be saved", async ({ page }) => {
  const { saved, sheet } = await open(page);
  await sheet.getByLabel("What to do").fill("اتصل يوم الأحد");
  await sheet.getByLabel("Amount").fill("70000");
  await sheet.getByRole("button", { name: "Save value and date" }).click();
  await expect(sheet).toContainText("70,000");
  await expect(sheet.getByLabel("What to do")).toHaveValue("اتصل يوم الأحد");
  await sheet.getByRole("button", { name: "Save next step" }).click();
  await expect.poll(() => saved.length).toBe(2);
  expect(saved[1]).toMatchObject({ path: "next-step", body: { nextStep: "اتصل يوم الأحد" } });
  expect(saved[1]?.ifMatch).not.toBe(saved[0]?.ifMatch);
});
