import { expect, test } from "@playwright/test";
import { json, WS } from "./agents-fixtures";
import { mockApi } from "./mock-api";

const selected = process.env["REVIEW_SCREEN"];

if (!selected || selected === "integrations") {
  test.use({ video: { mode: "on", size: { width: 1280, height: 720 } } });
  for (const [provider, motion] of [
    ["Odoo", "no-preference"],
    ["Odoo", "reduce"],
    ["Google Sheets", "no-preference"],
    ["Google Sheets", "reduce"],
    ["Zoho CRM", "no-preference"],
    ["Zoho CRM", "reduce"],
  ] as const) {
    test(`${provider} connection dialog with ${motion} motion`, async ({ page }) => {
      await page.emulateMedia({ reducedMotion: motion });
      await page.setViewportSize({ width: 1280, height: 720 });
      await mockApi(page, "default", "typical", "conversation", { integrations: true });
      await page.route(`**/v1/workspaces/${WS}/integrations`, (route) =>
        json(route, 200, { data: [], nextCursor: null, outboundAddress: null }),
      );
      await page.goto(`/w/${WS}/settings/integrations`);
      const connect = page
        .getByRole("article", { name: provider, exact: true })
        .getByRole("button", { name: "Connect", exact: true });
      await connect.focus();
      await page.keyboard.press("Enter");
      const dialog = page.getByRole("dialog");
      await expect(dialog).toHaveCSS("opacity", "1");
      await expect(dialog.getByRole("button", { name: "Connect", exact: true })).toBeInViewport();
      await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden();
      await expect(connect).toBeFocused();
    });
  }
}
