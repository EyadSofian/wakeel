import { randomBytes } from "node:crypto";
import { expect, type Page } from "@playwright/test";

/**
 * Creates an account and leaves the page signed in, at the new-workspace screen.
 *
 * It no longer fills a form. The public screen is Take a Demo and offers Google only (ADR-078 §9),
 * and a browser cannot complete a real Google round trip unattended. So the account is created
 * through the sign-up API — the same path every existing customer's account came from — and the
 * dev stack runs with `PUBLIC_REGISTRATION=open` for exactly this purpose. The session cookie
 * comes back on that response and is held by the page's context, so callers continue as before.
 *
 * Every suite that needs an account used to have its own copy of the form-filling lines, and when
 * sign-up gained a confirm field they all broke at once. Keeping one helper is what made this
 * change a single edit rather than six.
 *
 * The Take a Demo screen is covered for what it shows by auth.e2e.ts; registering through it is
 * not something an unattended browser can do.
 */
export async function fillSignUp(
  page: Page,
  { name, email, password }: { name: string; email: string; password: string },
): Promise<void> {
  const origin = new URL(page.url()).origin;
  const created = await page.request.post("/v1/auth/sign-up", {
    headers: { origin },
    data: { name, email, password },
  });
  if (!created.ok()) {
    throw new Error(`sign-up failed: ${created.status()} ${await created.text()}`);
  }
  await page.goto("/new-workspace");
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
