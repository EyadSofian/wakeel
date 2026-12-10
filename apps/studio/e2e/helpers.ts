import { randomBytes } from "node:crypto";
import { expect, type Page } from "@playwright/test";

/**
 * Fills whatever the sign-up form currently asks for and submits it.
 *
 * Every suite that needs an account had its own copy of these four lines, and when sign-up gained
 * a confirm field and show/hide controls, `getByLabel("Password")` started matching four elements
 * and all of them broke at once. The sequence lives here now so there is one place to change.
 *
 * The password fields are addressed by input type rather than by label, because that is the thing
 * that is actually unambiguous. The sign-up screen itself is covered by auth.e2e.ts.
 */
export async function fillSignUp(
  page: Page,
  { name, email, password }: { name: string; email: string; password: string },
): Promise<void> {
  await page.getByLabel(/name/i).first().fill(name);
  await page.getByLabel(/email/i).fill(email);
  const fields = page.locator('input[type="password"]');
  await fields.nth(0).fill(password);
  if ((await fields.count()) > 1) await fields.nth(1).fill(password);
  await page.getByRole("button", { name: "Create account" }).click();
}

/**
 * A fresh account, workspace and agent on the real api, open on Build. The agent is created through
 * the api with its starting spec, so no model key is needed; drafting with the Architect is not part
 * of these tests.
 */
export async function openNewBot(page: Page, label: string): Promise<{ ws: string; bot: string }> {
  const run = randomBytes(4).toString("hex");
  await page.goto("/sign-up");
  await fillSignUp(page, {
    name: "Agent builder",
    email: `${label}-${run}@example.test`,
    password: `e2e only ${run} pw`,
  });
  await expect(page.getByRole("heading", { name: "New workspace" })).toBeVisible();
  await page.getByLabel("Name").fill(`Agents ${run}`);
  await page.getByRole("button", { name: "Create workspace" }).click();
  await expect(page.getByRole("link", { name: "New agent" })).toBeVisible();
  const [, , ws] = new URL(page.url()).pathname.split("/");
  const session = await (await page.request.get("/v1/auth/session")).json();
  const created = await page.request.post(`/v1/workspaces/${ws}/agents`, {
    data: { name: "مساعد المتجر", description: "Answers questions about orders and returns for an online store." },
    headers: { origin: new URL(page.url()).origin, "x-csrf-token": session.csrfToken as string },
  });
  expect(created.ok(), await created.text()).toBe(true);
  const bot = (await created.json()).botId as string;
  await page.goto(`/w/${ws}/b/${bot}`);
  await expect(page.getByRole("heading", { name: "Ask for a change" })).toBeVisible();
  return { ws: ws ?? "", bot };
}
