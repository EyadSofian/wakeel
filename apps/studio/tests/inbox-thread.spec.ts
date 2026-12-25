import { expect, type Page, test } from "@playwright/test";
import { json, mockAgents, SHOT_TIME, WS } from "./agents-fixtures";
import { DETAIL, mockInbox, OPEN_THREAD } from "./inbox-fixtures";

/**
 * Writing in a conversation, against the mock API: a private note never becomes a reply, a draft
 * waits for its conversation, the log opens at the newest line, and a resolved one can be answered.
 */
type Sent = { url: string; body: { body: string; clientKey?: string } };

async function open(page: Page, thread: Record<string, unknown> = {}) {
  const sent: Sent[] = [];
  await page.setViewportSize({ width: 1440, height: 900 });
  await mockAgents(page, "default");
  await mockInbox(page, "default");
  const threads = `**/v1/workspaces/${WS}/inbox/threads`;
  // Any conversation answers with the same lines, under its own id.
  await page.route(`${threads}/*?**`, async (route) => {
    const id = new URL(route.request().url()).pathname.split("/").pop();
    const detail = structuredClone(DETAIL);
    return json(route, 200, { ...detail, thread: { ...detail.thread, ...thread, id } });
  });
  for (const path of ["messages", "notes"])
    await page.route(`${threads}/*/${path}`, (route) => {
      sent.push({ url: route.request().url(), body: route.request().postDataJSON() });
      return json(route, 202, { messageId: "imsg_x", outboundId: "iout_x", seq: 99, replayed: false });
    });
  await page.clock.setFixedTime(SHOT_TIME);
  await page.goto(`/w/${WS}/inbox?thread=${OPEN_THREAD}`);
  await expect(page.locator(".wk-composer__input")).toBeVisible();
  return sent;
}

const input = (page: Page) => page.locator(".wk-composer__input");
const tab = (page: Page, name: string) => page.locator(".wk-composer").getByRole("tab", { name });
const submit = (page: Page) => page.locator(".wk-composer button[type=submit]");

test("A private note is not offered as a reply, and each tab keeps its own text", async ({ page }) => {
  const sent = await open(page);
  await tab(page, "Private note").click();
  await input(page).fill("internal only");
  await tab(page, "Reply").click();
  await expect(input(page)).toHaveValue("");
  await expect(submit(page)).toBeDisabled();
  await input(page).fill("أهلًا بك");
  await tab(page, "Private note").click();
  await expect(input(page)).toHaveValue("internal only");
  await submit(page).click();
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0]?.url).toContain("/notes");
  await expect(input(page)).toHaveValue("");
  await tab(page, "Reply").click();
  await expect(input(page)).toHaveValue("أهلًا بك");
});

test("A draft waits for its conversation and is gone once it was sent", async ({ page }) => {
  const sent = await open(page);
  await input(page).fill("half a reply");
  await page.locator(".wk-thread-row").nth(1).click();
  await expect(input(page)).toHaveValue("");
  await page.locator(".wk-thread-row").nth(0).click();
  await expect(input(page)).toHaveValue("half a reply");
  await submit(page).click();
  await expect(input(page)).toHaveValue("");
  expect(sent).toHaveLength(1);
});

test("A conversation opens at its newest line", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page);
  const log = page.getByRole("log");
  await expect
    .poll(() => log.evaluate((el) => el.scrollHeight - el.clientHeight - el.scrollTop))
    .toBeLessThanOrEqual(1);
  expect(await log.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
});

test("A resolved conversation can be answered, and says the reply opens it again", async ({ page }) => {
  const sent = await open(page, { status: "resolved", cycleId: null, handler: "unassigned", ownerMembershipId: null });
  await expect(page.locator(".wk-composer")).toContainText("Your reply opens it again");
  await input(page).fill("One more thing");
  await submit(page).click();
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0]?.url).toContain("/messages");
});
