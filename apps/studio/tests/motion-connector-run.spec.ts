import { expect, test } from "@playwright/test";
import { BOT, mockAgents, WS } from "./agents-fixtures";

const selected = process.env["REVIEW_SCREEN"];
if (!selected || selected === "connector-run") {
  test.use({ video: { mode: "on", size: { width: 1280, height: 720 } } });
  for (const reducedMotion of ["no-preference", "reduce"] as const) {
    test(`opens connector output with ${reducedMotion} motion`, async ({ page }) => {
      await page.emulateMedia({ reducedMotion });
      await page.setViewportSize({ width: 1280, height: 720 });
      await mockAgents(page, "default", { connectorRun: "confirmed" });
      await page.goto(`/w/${WS}/b/${BOT}/runs?view=runs`);
      await page.getByText("متى يصل طلبي رقم 10482؟").first().click();
      const row = page.getByRole("button", { name: /append_lead/ });
      await row.focus();
      await expect(row).toHaveAttribute("aria-expanded", "false");
      await expect(row.getByText("مبيعات Google Sheets 2026 · حساب الاختبار")).toBeVisible();
      await page.keyboard.press("Enter");
      await expect(row).toHaveAttribute("aria-expanded", "true");
      await expect(page.getByText(/Leads!A2:A2/)).toBeVisible();
      await page.keyboard.press("Enter");
      await expect(row).toHaveAttribute("aria-expanded", "false");
      await expect(row).toBeFocused();
    });
  }
}
