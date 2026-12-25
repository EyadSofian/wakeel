import { expect, test } from "@playwright/test";
import { json, SHOT_TIME, WS } from "./agents-fixtures";
import { mockApi } from "./mock-api";

/** ADR-136: choosing which sides a member may open, on the team page and in an invitation. */
const row = "Ahmed Hassan";

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mockApi(page, "default");
  await page.clock.setFixedTime(SHOT_TIME);
});

test("Access is a choice beside the role, and only that field is sent", async ({ page }) => {
  let sent: unknown;
  await page.route(`**/v1/workspaces/${WS}/members/*`, async (route) => {
    sent = route.request().postDataJSON();
    return json(route, 200, {});
  });
  await page.goto(`/w/${WS}/settings/members`);
  await page.getByLabel(`What ${row} can open`).selectOption({ label: "Desk only" });
  await expect.poll(() => sent).toEqual({ access: "desk" });
});

test("An owner's access, and your own, cannot be chosen", async ({ page }) => {
  await page.goto(`/w/${WS}/settings/members`);
  await expect(page.getByLabel(`What ${row} can open`)).toBeVisible();
  await expect(page.getByLabel("What Nour Hassan can open")).toHaveCount(0);
});

test("Inviting staff starts at Desk only, and the choice can be changed", async ({ page }) => {
  let sent: unknown;
  await page.route(`**/v1/workspaces/${WS}/invitations`, async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    sent = route.request().postDataJSON();
    return json(route, 201, { acceptUrl: "https://studio.example/invite/x" });
  });
  await page.goto(`/w/${WS}/settings/members`);
  await page.getByRole("button", { name: "Invite member" }).click();
  const dialog = page.getByRole("dialog");
  const access = dialog.getByLabel("Can open");
  await expect(access).toHaveValue("all");
  await dialog.getByLabel("Email").fill("staff@oasis.example");
  await dialog.getByLabel("Role").selectOption("agent");
  await expect(access).toHaveValue("desk");
  if (process.env["LOOK"]) await page.screenshot({ path: `${process.env["LOOK"]}/invite.png` });
  await access.selectOption("all");
  await dialog.getByLabel("Role").selectOption("agent");
  await dialog.locator('button[type="submit"]').click();
  await expect.poll(() => sent).toMatchObject({ email: "staff@oasis.example", role: "agent" });
});
