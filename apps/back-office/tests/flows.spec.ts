import { expect, type Locator, type Page, test } from "@playwright/test";
import { type FlowApi, flowApi, RIGHT_CODE, WRONG_CODE } from "./flow-api";
import { USR, WS } from "./mock-api";

/**
 * `pnpm back-office:flows`: the Back Office's destructive actions, driven through the screens
 * against a stateful mock of the api's rules (flow-api.ts). Each flow checks what the page shows
 * and what was sent: the step-up dialog, the repeat after a code, the refusals, and the revision
 * each change carries.
 */

const USER = `/admin/users/${USR(1)}`;
const STEP_UP = /^Confirm it is you$/;
const REASON = "Repeated chargebacks on this account.";

let api: FlowApi;

test.beforeEach(async ({ page }) => {
  api = await flowApi(page);
});

const stepUpDialog = (page: Page) => page.getByRole("dialog", { name: STEP_UP });

/** Types a code into the open step-up dialog and confirms it. */
async function enterCode(page: Page, code: string) {
  const dialog = stepUpDialog(page);
  await dialog.getByRole("textbox").fill(code);
  await dialog.getByRole("button", { name: "Confirm" }).click();
}

/** Enters the right code and waits for the dialog to go, so the repeated action is under way. */
async function stepUp(page: Page) {
  await enterCode(page, RIGHT_CODE);
  await expect(stepUpDialog(page)).toBeHidden();
}

/** Opens the person's suspend dialog, gives a reason and presses its confirm button. */
async function suspendUser(page: Page): Promise<Locator> {
  await page.goto(USER);
  await page.getByRole("button", { name: "Suspend account" }).click();
  const dialog = page.getByRole("dialog").filter({ hasNot: page.getByRole("dialog", { name: STEP_UP }) });
  await dialog.getByRole("textbox").fill(REASON);
  await dialog.getByRole("button", { name: "Suspend account" }).click();
  return dialog;
}

test.describe("step-up", () => {
  test("a refused action asks for a code, then repeats once and succeeds; the next one does not ask", async ({
    page,
  }) => {
    await suspendUser(page);
    await expect(stepUpDialog(page)).toBeVisible();
    await expect.poll(() => api.applied).toEqual([]);

    await stepUp(page);
    await expect(page.getByRole("dialog")).toBeHidden();
    // Refused once, repeated once: two requests, one change.
    await expect.poll(() => api.calls("POST", `/v1/admin/users/${USR(1)}/suspend`).length).toBe(2);
    await expect.poll(() => api.applied).toEqual(["user.suspend"]);
    await expect(page.getByRole("button", { name: "Restore account" })).toBeVisible();

    // Stepped up for this session: restoring goes straight through.
    await page.getByRole("button", { name: "Restore account" }).click();
    const restore = page.getByRole("dialog");
    await restore.getByRole("textbox").fill("The chargeback was withdrawn.");
    await restore.getByRole("button", { name: "Restore account" }).click();
    await expect(page.getByRole("button", { name: "Suspend account" })).toBeVisible();
    expect(api.calls("POST", `/v1/admin/users/${USR(1)}/unsuspend`)).toHaveLength(1);
    await expect.poll(() => api.applied).toEqual(["user.suspend", "user.unsuspend"]);
  });

  test("a wrong code is said so in the dialog, changes nothing, and the right one still works", async ({ page }) => {
    await suspendUser(page);
    await enterCode(page, WRONG_CODE);
    await expect(stepUpDialog(page).getByText("That two-factor code is not correct")).toBeVisible();
    await expect(stepUpDialog(page)).toBeVisible();
    await expect.poll(() => api.applied).toEqual([]);

    await enterCode(page, RIGHT_CODE);
    await expect(stepUpDialog(page)).toBeHidden();
    await expect.poll(() => api.applied).toEqual(["user.suspend"]);
  });

  test("after five wrong codes even the right one is refused for a while", async ({ page }) => {
    await suspendUser(page);
    for (let i = 0; i < 5; i += 1) {
      await enterCode(page, WRONG_CODE);
      await expect(stepUpDialog(page).getByText("That two-factor code is not correct")).toBeVisible();
    }
    await enterCode(page, RIGHT_CODE);
    await expect(stepUpDialog(page).getByText("Too many requests")).toBeVisible();
    await expect(stepUpDialog(page).getByText("Wait 900 seconds and try again.")).toBeVisible();
    await expect.poll(() => api.applied).toEqual([]);
    expect(api.calls("POST", "/v1/admin/step-up")).toHaveLength(6);
  });

  test("cancelling the code shows the refusal in the action's dialog and changes nothing", async ({ page }) => {
    const dialog = await suspendUser(page);
    await stepUpDialog(page).getByRole("button", { name: "Cancel" }).click();
    await expect(stepUpDialog(page)).toBeHidden();
    await expect(dialog.getByText("Confirm it is you")).toBeVisible();
    expect(api.calls("POST", `/v1/admin/users/${USR(1)}/suspend`)).toHaveLength(1);
    await expect.poll(() => api.applied).toEqual([]);
  });

  test("a code field takes digits only and cannot be confirmed until it has six", async ({ page }) => {
    await suspendUser(page);
    const dialog = stepUpDialog(page);
    await dialog.getByRole("textbox").fill("12ab3");
    await expect(dialog.getByRole("textbox")).toHaveValue("123");
    await expect(dialog.getByRole("button", { name: "Confirm" })).toBeDisabled();
    expect(api.calls("POST", "/v1/admin/step-up")).toHaveLength(0);
  });
});

test.describe("administrators", () => {
  const grantDialog = (page: Page) => page.getByRole("dialog", { name: "Grant administrative access" });

  test("a role above the operator's own is refused inside the dialog; a role within it is granted", async ({
    page,
  }) => {
    await page.goto("/admin/admins");
    await page.getByRole("button", { name: "Grant access" }).click();
    await grantDialog(page).getByLabel("User id").fill(USR(30));
    await grantDialog(page).getByLabel("Role").selectOption("superadmin");
    await grantDialog(page).getByRole("button", { name: "Grant access" }).click();
    await stepUp(page);

    // The refusal is where the operator is looking: in the dialog, which stays open.
    await expect(grantDialog(page).getByText("This role is above your own")).toBeVisible();
    await expect.poll(() => api.applied).toEqual([]);

    await grantDialog(page).getByLabel("Role").selectOption("support");
    await grantDialog(page).getByRole("button", { name: "Grant access" }).click();
    await expect(grantDialog(page)).toBeHidden();
    await expect.poll(() => api.applied).toEqual(["admin.grant:support"]);
    expect(api.calls("POST", "/v1/admin/admins").at(-1)?.body).toMatchObject({ userId: USR(30), roleKey: "support" });
    await expect(page.getByRole("cell", { name: "new.admin@ops.example" })).toBeVisible();
  });

  test("revoking asks for a code, removes the grant, and the operator cannot revoke themselves", async ({ page }) => {
    await page.goto("/admin/admins");
    const own = page.getByRole("row").filter({ hasText: "layla@ops.example" });
    await expect(own.getByRole("button", { name: "Revoke" })).toBeDisabled();

    await page
      .getByRole("row")
      .filter({ hasText: "karim@ops.example" })
      .getByRole("button", { name: "Revoke" })
      .click();
    const dialog = page.getByRole("dialog", { name: "Revoke administrative access" });
    await dialog.getByRole("button", { name: "Revoke" }).click();
    await stepUp(page);
    await expect.poll(() => api.applied).toEqual(["admin.revoke"]);
    await expect(dialog).toBeHidden();
    await expect.poll(() => api.calls("DELETE", `/v1/admin/admins/${USR(7)}`).length).toBe(2);
    await expect(page.getByRole("cell", { name: "karim@ops.example" })).toBeHidden();
  });
});

test.describe("subscriptions", () => {
  test("suspend asks for a code and sends the revision; resume does not ask; cancel asks", async ({ page }) => {
    await page.goto(`/admin/workspaces/${WS(1)}`);
    await page.getByRole("button", { name: "Suspend", exact: true }).click();
    const suspend = page.getByRole("dialog", { name: "Suspend this workspace" });
    await suspend.getByLabel("Why").fill("Unpaid invoice INV-2048.");
    await suspend.getByRole("button", { name: "Suspend", exact: true }).click();
    await stepUp(page);
    // Refused, then repeated with the same revision: the code does not change what is being changed.
    await expect
      .poll(() =>
        api.calls("POST", "/v1/admin/subscriptions/sub_01m9jhrgda85jdpatsg9p9x001/suspend").map((c) => c.ifMatch),
      )
      .toEqual(['"2"', '"2"']);
    await expect(suspend).toBeHidden();
    await expect(page.getByRole("button", { name: "Resume" })).toBeVisible();

    await page.getByRole("button", { name: "Resume" }).click();
    const resume = page.getByRole("dialog", { name: "Resume this workspace" });
    await resume.getByLabel("Why").fill("The invoice was paid today.");
    await resume.getByRole("button", { name: "Resume" }).click();
    await expect(resume).toBeHidden();
    expect(api.calls("POST", "/v1/admin/subscriptions/sub_01m9jhrgda85jdpatsg9p9x001/resume")[0]?.ifMatch).toBe('"3"');

    await page.getByRole("button", { name: "Cancel subscription" }).click();
    const cancel = page.getByRole("dialog", { name: "Cancel this subscription" });
    await cancel.getByLabel("Why").fill("The customer closed the account.");
    await cancel.getByRole("button", { name: "Cancel subscription" }).click();
    await expect(cancel).toBeHidden();
    await expect
      .poll(() => api.applied)
      .toEqual(["subscription.suspend", "subscription.resume", "subscription.cancel"]);
  });

  test("a reason shorter than eight characters cannot be sent", async ({ page }) => {
    await page.goto(`/admin/workspaces/${WS(1)}`);
    await page.getByRole("button", { name: "Cancel subscription" }).click();
    const cancel = page.getByRole("dialog", { name: "Cancel this subscription" });
    await cancel.getByLabel("Why").fill("short");
    await expect(cancel.getByRole("button", { name: "Cancel subscription" })).toBeDisabled();
    expect(api.sent).toEqual([]);
  });
});

test.describe("plans", () => {
  test("publishing a draft needs no code and sends its revision; retiring asks for one", async ({ page }) => {
    await page.goto("/admin/plans/business");
    await page.getByRole("button", { name: "Publish" }).click();
    const publish = page.getByRole("dialog", { name: "Publish v2" });
    await publish.getByRole("button", { name: "Publish" }).click();
    await expect(publish).toBeHidden();
    await expect(stepUpDialog(page)).toBeHidden();
    const sent = api.calls("POST", "/v1/admin/plans/versions/pln_01m9jhrgda85jdpatsg9p9x002/publish");
    expect(sent.map((s) => s.ifMatch)).toEqual(['"1"']);

    await page.getByRole("button", { name: "Retire" }).click();
    const retire = page.getByRole("dialog", { name: "Retire v2" });
    await retire.getByLabel("Why").fill("Replaced by the 2027 catalogue.");
    await retire.getByRole("button", { name: "Retire" }).click();
    await stepUp(page);
    await expect.poll(() => api.applied).toEqual(["plan.publish", "plan.retire"]);
    expect(api.calls("POST", "/v1/admin/plans/versions/pln_01m9jhrgda85jdpatsg9p9x002/retire").at(-1)?.body).toEqual({
      reason: "Replaced by the 2027 catalogue.",
    });
  });
});

test.describe("request paths", () => {
  test("an id from the address bar is sent as one encoded segment", async ({ page }) => {
    const asked = page.waitForRequest((r) => new URL(r.url()).pathname.startsWith("/v1/admin/users/usr_x"));
    await page.goto("/admin/users/usr_x%2F..%2Fadmins%3Fall");
    expect(new URL((await asked).url()).pathname).toBe("/v1/admin/users/usr_x%2F..%2Fadmins%3Fall");
  });
});
