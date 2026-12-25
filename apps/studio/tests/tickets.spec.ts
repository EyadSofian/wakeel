import { expect, type Page, test } from "@playwright/test";
import { json, mockAgents, SHOT_TIME, WS } from "./agents-fixtures";
import { DETAIL, mockInbox, OPEN_THREAD } from "./inbox-fixtures";
import { ME, mockTickets, TICKET } from "./tickets-fixtures";

/** ADR-139 in the browser: find a ticket, take it, solve it, reopen it, and open one by hand. */
async function start(page: Page, path: string) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mockAgents(page, "default");
  await mockInbox(page, "default");
  const mock = await mockTickets(page);
  await page.clock.setFixedTime(SHOT_TIME);
  await page.goto(`/w/${WS}${path}`);
  return mock;
}

test("A ticket is opened from the list, taken, solved with a note and reopened", async ({ page }) => {
  const { calls } = await start(page, "/tickets");
  await expect(page.getByRole("link", { name: "Tickets" })).toHaveAttribute("aria-current", "page");
  await page.getByRole("row", { name: /ORD-2026-45123/ }).press("Enter");
  await expect(page).toHaveURL(new RegExp(`ticket=${TICKET}`));
  const sheet = page.getByRole("dialog", { name: "Ticket 42" });
  await sheet.getByRole("button", { name: "Take ticket" }).click();
  await expect(sheet.getByRole("button", { name: "Take ticket" })).toBeHidden();
  await expect(sheet.getByLabel("Assignee")).toHaveValue(ME);
  await sheet.getByLabel("Priority").selectOption("urgent");
  await expect(sheet.getByLabel("Priority")).toHaveValue("urgent");
  await sheet.getByRole("button", { name: "Solve", exact: true }).click();
  await sheet.getByLabel("What solved it").fill("أُعيد إرسال الطلب");
  await sheet.getByRole("button", { name: "Solve ticket" }).click();
  await expect(sheet.getByRole("button", { name: "Reopen" })).toBeVisible();
  await expect(sheet.getByText("أُعيد إرسال الطلب")).toBeVisible();
  await expect(sheet.getByLabel("Priority")).toBeDisabled();
  await sheet.getByRole("button", { name: "Reopen" }).click();
  await expect(sheet.getByRole("button", { name: "Solve", exact: true })).toBeVisible();
  expect(calls).toEqual([
    { method: "POST", path: `/${TICKET}/assign`, body: { membershipId: ME }, ifMatch: undefined },
    { method: "PATCH", path: `/${TICKET}`, body: { priority: "urgent" }, ifMatch: '"2"' },
    { method: "POST", path: `/${TICKET}/solve`, body: { solution: "أُعيد إرسال الطلب" }, ifMatch: undefined },
    { method: "POST", path: `/${TICKET}/reopen`, body: {}, ifMatch: undefined },
  ]);
  await page.keyboard.press("Escape");
  await expect(page).not.toHaveURL(/ticket=/);
});

test("The list follows its view, and a new ticket opens once it exists", async ({ page }) => {
  const { calls, views } = await start(page, "/tickets");
  await page.getByText("Solved", { exact: true }).last().click();
  await expect(page.getByText("No solved tickets yet")).toBeVisible();
  expect(views).toEqual(["unsolved", "solved"]);
  await page.getByRole("button", { name: "New ticket" }).click();
  const dialog = page.getByRole("dialog", { name: "New ticket" });
  await expect(dialog.getByRole("button", { name: "Create ticket" })).toBeDisabled();
  await dialog.getByLabel("Subject").fill("Broken link in the welcome email");
  await dialog.getByRole("button", { name: "Create ticket" }).click();
  await expect(page.getByRole("dialog", { name: "Ticket 42" })).toBeVisible();
  expect(calls[0]?.body).toEqual({ subject: "Broken link in the welcome email", priority: "normal" });
});

test("A conversation leads to its ticket and back, or opens one", async ({ page }) => {
  const { calls } = await start(page, `/inbox?thread=${OPEN_THREAD}`);
  await page.getByRole("link", { name: "Ticket 42" }).click();
  await page.getByRole("link", { name: "Open conversation" }).click();
  await expect(page).toHaveURL(new RegExp(`/inbox\\?thread=${OPEN_THREAD}`));

  await page.route(`**/inbox/threads/${OPEN_THREAD}?**`, (r) => json(r, 200, { ...DETAIL, ticket: null }));
  await page.reload();
  await page.getByRole("button", { name: "New ticket" }).click();
  await page.getByLabel("Subject").fill("شكوى");
  await page.getByRole("button", { name: "Create ticket" }).click();
  await expect.poll(() => calls.length).toBe(1);
  expect(calls[0]?.body).toEqual({ subject: "شكوى", priority: "normal", threadId: OPEN_THREAD });
});

test("Someone who may only read sees no way to change a ticket", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mockAgents(page, "default");
  await mockInbox(page, "default");
  await mockTickets(page);
  await page.route(`**/v1/workspaces/${WS}`, (route) =>
    json(route, 200, {
      id: WS,
      name: "Oasis Store",
      slug: "oasis",
      plan: "agency",
      region: "default",
      settings: {},
      createdAt: "2026-11-02T09:30:00.000Z",
      updatedAt: "2026-11-02T09:30:00.000Z",
      role: "viewer",
      permissions: ["workspace.read", "bot.read", "member.read", "inbox.read", "ticket.read"],
    }),
  );
  await page.goto(`/w/${WS}/tickets?ticket=${TICKET}`);
  const sheet = page.getByRole("dialog", { name: "Ticket 42" });
  await expect(sheet.getByText("What happened")).toBeVisible();
  for (const name of ["Take ticket", "Solve", "Wait for the customer"])
    await expect(sheet.getByRole("button", { name, exact: true })).toHaveCount(0);
  await expect(sheet.getByLabel("Priority")).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "New ticket" })).toHaveCount(0);
});
