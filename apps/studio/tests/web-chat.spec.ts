import { expect, test } from "@playwright/test";
import { BOT, mockAgents, SHOT_TIME, WS } from "./agents-fixtures";
import { mockWebChat } from "./web-chat-fixtures";

/**
 * Agent → Web chat (ADR-124) as a builder uses it, on the mock API with the real preview page:
 * edit the look, add, reorder, duplicate, delete and undo a popup, try the rules in the preview,
 * take the AI's proposals, save with the ETag that was read, and meet a conflict.
 */
const ROUTE = `/w/${WS}/b/${BOT}/web-chat`;
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(SHOT_TIME);
  await mockAgents(page, "default");
});

test("edit, reorder, preview, draft with AI and save", async ({ page }) => {
  const calls = await mockWebChat(page, "default");
  await page.goto(ROUTE);
  const preview = page.frameLocator('iframe[title="Preview of the web chat"]');
  await expect(page.getByText("Shows on this page: 1 of 3 popups.")).toBeVisible();
  await expect(preview.getByText("خصم الشتاء على كل الدورات")).toBeVisible();

  // Look: the name changes in the real widget's header as it is typed.
  const save = page.getByRole("button", { name: "Save changes" });
  await expect(save).toBeDisabled();
  await page.getByLabel("Name", { exact: true }).fill("Majed");
  await page.getByRole("button", { name: "Chat", exact: true }).click();
  await expect(preview.getByRole("dialog", { name: "Majed" })).toBeVisible();
  await expect(page.getByText("Unsaved changes")).toBeVisible();

  // Popups: add one, write it, move it to the top, duplicate, delete and undo.
  await page.getByRole("link", { name: "Popups", exact: true }).click();
  await page.getByRole("button", { name: "Add popup" }).first().click();
  await page.getByLabel("Text", { exact: true }).first().fill("Need help choosing? **Ask me**");
  await page.getByLabel("Show on addresses containing").fill("/courses/");
  await page.getByRole("button", { name: "Move popup 4 up" }).click();
  await page.getByRole("button", { name: "Move popup 3 up" }).click();
  await page.getByRole("button", { name: "Move popup 2 up" }).click();
  const rows = page.getByRole("list", { name: "Popups, in the order they show" }).getByRole("listitem");
  await expect(rows.first()).toContainText("Need help choosing?");
  await page.getByRole("button", { name: "Duplicate popup 1" }).click();
  await expect(rows).toHaveCount(5);
  await page.getByRole("button", { name: "Delete popup 2" }).click();
  await expect(rows).toHaveCount(4);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(rows).toHaveCount(5);
  await page.getByRole("button", { name: "Delete popup 2" }).click();

  // The preview tries the rules on a course page, as a guest.
  await page.getByRole("button", { name: "Popup", exact: true }).click();
  await page.getByText("Try another page").click();
  await page.getByLabel("Page address").fill("/ar/courses/revit");
  await expect(page.getByText("Shows on this page: 3 of 4 popups.")).toBeVisible();

  // Draft with AI: proposals are reviewed, one is left out, the other joins the draft.
  await page.getByRole("button", { name: "Draft with AI" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Written from 38 pages of your site.");
  await dialog.getByRole("checkbox").nth(1).uncheck();
  await dialog.getByRole("button", { name: "Add 1 popup" }).click();
  await expect(rows).toHaveCount(5);
  expect(calls.drafts).toBe(1);

  await save.click();
  await expect(page.getByText("All changes saved")).toBeVisible();
  expect(calls.saves).toHaveLength(1);
  expect(calls.saves[0]?.ifMatch).toBe('"w-0000000000000001"');
  const saved = calls.saves[0]?.body as { title: string; popups: { text: string; showOn?: string[] }[] };
  expect(saved.title).toBe("Majed");
  expect(saved.popups.map((p) => p.text)).toEqual([
    "Need help choosing? **Ask me**",
    "محتار في **{{course}}**؟ اسألني عن المحتوى والمواعيد",
    "طلبك رقم ORD-2026-45123؟ تابع حالته من هنا",
    "خصم الشتاء على كل الدورات حتى نهاية الشهر",
    "تبحث عن دورة BIM؟ أرشح لك الأنسب لخبرتك",
  ]);
  expect(saved.popups[0]?.showOn).toEqual(["/courses/"]);

  // A second save sends the new ETag; an uploaded picture fills the picture address.
  await page.getByRole("link", { name: "Identity", exact: true }).click();
  await page.locator('input[type="file"]').setInputFiles({ name: "majed.png", mimeType: "image/png", buffer: PNG });
  await expect(page.locator(".wk-webchat__avatar-face img")).toHaveAttribute(
    "src",
    /\/avatar\/[0-9a-f]{16}\.webp$|\/avatar\/[0-9a-f]{16}\.png$/,
  );
  expect(calls.uploads[0]?.mime).toMatch(/^image\/(webp|png)$/);
  await page.getByLabel("Subtitle").fill("Engineering courses");
  await save.click();
  await expect(page.getByText("All changes saved")).toBeVisible();
  expect(calls.saves[1]?.ifMatch).toBe('"w-0000000000000002"');
});

test("a stale save offers to load the other copy or keep mine", async ({ page }) => {
  await mockWebChat(page, "conflict");
  await page.goto(ROUTE);
  await page.getByLabel("Name", { exact: true }).fill("Majed");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Someone saved this web chat after you opened it.")).toBeVisible();
  await page.getByRole("button", { name: "Keep my changes" }).click();
  await expect(page.getByLabel("Name", { exact: true })).toHaveValue("Majed");
  await expect(page.getByText("Unsaved changes")).toBeVisible();
});

test("an agent without a web chat gets one with a click; the identity secret is shown once", async ({ page }) => {
  await mockWebChat(page, "empty");
  await page.goto(ROUTE);
  await expect(page.getByText("This agent has no web chat yet")).toBeVisible();
  await page.unroute(`**/v1/workspaces/${WS}/channels`);
  await mockWebChat(page, "default");
  await page.getByRole("button", { name: "Add web chat" }).click();
  await expect(page.getByRole("heading", { name: "Identity" })).toBeVisible();
  await page.getByRole("link", { name: "Deploy", exact: true }).click();
  await expect(page.getByText(`https://api.wakeel.test/chat/v1/${"chn_"}`, { exact: false }).first()).toBeVisible();
  await page.getByRole("button", { name: "Inside the page" }).click();
  await expect(page.getByText(/data-target="wakeelk-chat"/)).toBeVisible();
  await page.getByRole("button", { name: "Floating button" }).click();
  await expect(
    page.getByText(/<script src="https:\/\/api\.wakeel\.test\/chat\/v1\/chn_.*\.js" async><\/script>/),
  ).toBeVisible();
  await page.getByRole("button", { name: "Create secret" }).click();
  await expect(page.getByTestId("shown-once")).toHaveValue("wk_test_identity_secret_shown_once");
});
