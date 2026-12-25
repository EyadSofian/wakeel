import { expect, type Page, test } from "@playwright/test";
import { json, WS } from "./agents-fixtures";
import { BOT } from "./canvas-fixtures";
import { CHANNELS } from "./inbox-fixtures";
import { mockApi } from "./mock-api";

/** Settings → Integrations (ADR-140): channels and apps on one page. */

const HUB = `/w/${WS}/settings/integrations`;

async function open(page: Page, path = HUB, channels: unknown[] = CHANNELS) {
  await mockApi(page, "default", "typical", "conversation", { integrations: true });
  await page.route(`**/v1/workspaces/${WS}/integrations*`, (route) =>
    json(route, 200, { data: [], nextCursor: null, outboundAddress: null }),
  );
  await page.route(`**/v1/workspaces/${WS}/channels`, (route) =>
    json(route, 200, { data: channels, nextCursor: null }),
  );
  await page.goto(path);
}

test("the old channels address arrives here, and an agent's link still opens its channel with it chosen", async ({
  page,
}) => {
  await open(page, `/w/${WS}/channels?connect=whatsapp&agent=${BOT}`);
  await expect(page).toHaveURL(/\/settings\/integrations\?connect=whatsapp/);
  const dialog = page.getByRole("dialog", { name: "Connect WhatsApp" });
  await expect(dialog.getByLabel("Answering agent")).toHaveValue(BOT);
});

test("a channel's agent is changed from its panel, opened with the keyboard", async ({ page }) => {
  await open(page);
  let sent: unknown;
  await page.route(`**/v1/workspaces/${WS}/channels/${CHANNELS[1]?.id}`, (route) => {
    sent = route.request().postDataJSON();
    return json(route, 200, { ...CHANNELS[1], botId: BOT });
  });
  await page.getByRole("row").filter({ hasText: "Website chat" }).focus();
  await page.keyboard.press("Enter");
  const sheet = page.getByRole("dialog", { name: "Website" });
  await sheet.getByLabel("Answering agent").selectOption(BOT);
  await expect.poll(() => sent).toEqual({ botId: BOT });
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
});

test("what needs a person is the first row, and deleting asks first", async ({ page }) => {
  await open(page);
  const first = page.getByRole("row").nth(1);
  await expect(first).toContainText("Paused");
  await first.click();
  const sheet = page.getByRole("dialog", { name: "Page" });
  await expect(sheet).toContainText("The access token is not valid");
  let deleted = false;
  await page.route(`**/v1/workspaces/${WS}/channels/${CHANNELS[2]?.id}`, (route) => {
    deleted = route.request().method() === "DELETE";
    return route.fulfill({ status: 204 });
  });
  await sheet.getByRole("button", { name: "Delete channel" }).click();
  const ask = page.getByRole("dialog", { name: "Delete this channel?" });
  await expect(ask).toBeVisible();
  expect(deleted).toBe(false);
  await ask.getByRole("button", { name: "Delete channel" }).click();
  await expect.poll(() => deleted).toBe(true);
  await expect(sheet).toBeHidden();
});

test("a member who may not manage channels is offered apps only", async ({ page }) => {
  await open(page);
  await expect(page.getByRole("article", { name: "WhatsApp" })).toBeVisible();
  await page.route(`**/v1/workspaces/${WS}`, (route) =>
    json(route, 200, {
      id: WS,
      name: "Oasis Store",
      slug: "oasis",
      role: "builder",
      access: "studio",
      permissions: ["workspace.read", "bot.read", "integration.read", "integration.manage"],
      createdAt: "2026-11-02T00:00:00.000Z",
      updatedAt: "2026-11-02T00:00:00.000Z",
    }),
  );
  await page.reload();
  await expect(page.getByRole("article", { name: "Odoo" })).toBeVisible();
  await expect(page.getByRole("article", { name: "WhatsApp" })).toHaveCount(0);
});
