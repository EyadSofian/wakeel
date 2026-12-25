import { expect, type Page, test } from "@playwright/test";
import { inboxFilesEn as words } from "../src/i18n/messages/inbox-files";
import { mockAgents, SHOT_TIME, WS } from "./agents-fixtures";
import { attach, mockInboxFiles } from "./inbox-files-fixtures";
import { mockInbox, OPEN_THREAD } from "./inbox-fixtures";

/** Sending files and templates, and assigning, against the mock API (ADR-133). */
async function open(page: Page, thread: object = {}) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mockAgents(page, "default");
  await mockInbox(page, "default");
  const calls = await mockInboxFiles(page, { thread });
  await page.clock.setFixedTime(SHOT_TIME);
  await page.goto(`/w/${WS}/inbox?thread=${OPEN_THREAD}`);
  await expect(page.locator(".wk-composer__input")).toBeVisible();
  return calls;
}
const submit = (page: Page) => page.locator(".wk-composer button[type=submit]");
const chips = (page: Page) => page.locator(".wk-attached__item");

test("A file is uploaded, sent without any text, and leaves the composer", async ({ page }) => {
  const calls = await open(page);
  await expect(submit(page)).toBeDisabled();
  await attach(page, "عرض السعر.pdf");
  await expect(chips(page)).toContainText(words["files.ready"]);
  await submit(page).click();
  await expect.poll(() => calls.sent.length).toBe(1);
  expect(calls.sent[0]).toMatchObject({ body: "" });
  expect(calls.sent[0]?.["attachmentIds"]).toHaveLength(1);
  await expect(chips(page)).toHaveCount(0);
});

test("A refused file says why and holds the reply until it is removed", async ({ page }) => {
  await open(page);
  await page.locator(".wk-composer__input").fill("شوف الملف");
  await attach(page, "setup.exe");
  await expect(chips(page)).toContainText(words["files.error.type_not_allowed"]);
  await expect(submit(page)).toBeDisabled();
  await page.getByRole("button", { name: "Remove setup.exe" }).click();
  await expect(submit(page)).toBeEnabled();
});

test("A file waits in its own conversation and is never part of a private note", async ({ page }) => {
  await open(page);
  await attach(page, "a.pdf");
  await expect(chips(page)).toHaveCount(1);
  await page.locator(".wk-composer").getByRole("tab", { name: "Private note" }).click();
  await expect(chips(page)).toHaveCount(0);
  await page.locator(".wk-composer").getByRole("tab", { name: "Reply" }).click();
  await expect(chips(page)).toHaveCount(1);
});

test("With the window closed a template is filled, previewed and sent, and the draft is not", async ({ page }) => {
  const calls = await open(page, { windowState: "closed" });
  await page.getByRole("button", { name: words["templates.send"] }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText(words["templates.why.header_media"]);
  await dialog.getByRole("button", { name: /order_update/ }).click();
  const send = dialog.getByRole("button", { name: words["templates.confirm"] });
  await expect(send).toBeDisabled();
  await dialog.getByRole("textbox").nth(0).fill("مي");
  await dialog.getByRole("textbox").nth(1).fill("45123");
  await expect(dialog).toContainText("أهلًا مي، طلبك رقم 45123");
  await send.click();
  await expect(dialog).toHaveCount(0);
  expect(calls.templates).toHaveLength(1);
  expect(calls.templates[0]).toMatchObject({ values: { "1": "مي", "2": "45123" } });
  expect(calls.sent).toHaveLength(0);
});

test("Sending a template with the window open leaves the reply's draft alone", async ({ page }) => {
  const calls = await open(page);
  await page.locator(".wk-composer__input").fill("half a reply");
  await page.getByRole("button", { name: words["templates.send"] }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: /welcome_back/ }).click();
  await dialog.getByRole("button", { name: words["templates.confirm"] }).click();
  await expect(dialog).toHaveCount(0);
  expect(calls.templates).toHaveLength(1);
  expect(calls.sent).toHaveLength(0);
  await expect(page.locator(".wk-composer__input")).toHaveValue("half a reply");
});

test("A conversation is assigned to a teammate", async ({ page }) => {
  const calls = await open(page);
  await page.locator(".wk-thread, main").getByRole("button", { name: "More actions" }).last().click();
  await page.getByRole("menuitem", { name: words["assign.action"] }).click();
  const dialog = page.getByRole("dialog");
  // Sara may open Studio only (ADR-136), so a conversation given to her would be out of sight.
  await expect(dialog.getByRole("option", { name: "Ahmed Hassan" })).toHaveCount(1);
  await expect(dialog.getByRole("option", { name: "Sara Mansour" })).toHaveCount(0);
  await dialog.getByRole("combobox").selectOption("");
  await dialog.getByRole("button", { name: words["assign.confirm"] }).click();
  await expect(dialog).toHaveCount(0);
  expect(calls.assigned).toEqual([{ membershipId: null }]);
});

test("The channel's templates are updated from its panel once an account ID is given", async ({ page }) => {
  await open(page);
  const patches: unknown[] = [];
  await page.route(`**/v1/workspaces/${WS}/channels/chn_*`, (route) => {
    patches.push(route.request().postDataJSON());
    return route.fulfill({ status: 200, contentType: "application/json", body: "{}" });
  });
  await page.goto(`/w/${WS}/channels`);
  await page.getByRole("row").filter({ hasText: "خط المبيعات" }).click();
  await page.getByRole("button", { name: words["templates.manage"] }).click();
  const dialog = page.getByRole("dialog", { name: words["templates.manage"] });
  const update = dialog.getByRole("button", { name: words["templates.sync"] });
  await expect(update).toBeDisabled();
  await dialog.getByRole("textbox").first().fill("1029384756");
  await update.click();
  await expect.poll(() => patches).toEqual([{ settings: { businessAccountId: "1029384756" } }]);
  await expect(dialog).toContainText("order_update");
  // Closing it leaves the channel's own panel open behind it.
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("dialog", { name: "خط المبيعات" })).toBeVisible();
});

test("The newest line stays in sight when a picture loads late and the composer grows", async ({ page }) => {
  await open(page);
  await expect(page.locator("img.wk-file__picture")).toBeVisible();
  await attach(page, "a.pdf", "b.pdf", "c.pdf");
  await expect(chips(page)).toHaveCount(3);
  const log = page.getByRole("log");
  await expect
    .poll(() => log.evaluate((el) => el.scrollHeight - el.clientHeight - el.scrollTop))
    .toBeLessThanOrEqual(1);
});
