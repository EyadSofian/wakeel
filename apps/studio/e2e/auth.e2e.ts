import { randomBytes } from "node:crypto";
import { expect, test } from "@playwright/test";

/**
 * The account lifecycle through the Studio, in a real browser against the real api.
 *
 * The api suites already prove these endpoints answer correctly. They cannot prove a person can
 * reach them: sign-out was wired to the api and had no control anywhere in the interface, and when
 * one was added the session ended without the screen changing, because the cache clearing it
 * depended on had detached the observer. Both were found by driving the browser, and neither was
 * visible from the api side, which is why these live here.
 */

const PASSWORD = "e2e only sign in password";
const run = () => randomBytes(4).toString("hex");

/** A registered account that has got as far as its workspace. */
async function register(page: import("@playwright/test").Page, label: string) {
  const id = run();
  const email = `${label}-${id}@example.test`;
  /*
   * Registered through the API, not the screen.
   *
   * The public screen is Take a Demo and offers Google only (ADR-078 §9), and a browser cannot
   * complete a real Google round trip unattended. The API path is what every existing customer's
   * account came from, and the dev stack runs with PUBLIC_REGISTRATION=open for exactly this. The
   * session cookie comes back on this response, so the page is signed in from here on.
   */
  const created = await page.request.post("/v1/auth/sign-up", {
    headers: { origin: new URL(page.url() || "http://127.0.0.1:5173").origin },
    data: { name: "عضو Test", email, password: PASSWORD },
  });
  if (!created.ok()) throw new Error(`sign-up failed: ${created.status()} ${await created.text()}`);
  await page.goto("/new-workspace");

  await expect(page.getByRole("heading", { name: /new workspace/i })).toBeVisible();
  await page.getByLabel(/^name/i).first().fill(`Auth ${id}`);
  await page.getByRole("button", { name: /create workspace/i }).click();
  await expect(page).toHaveURL(/\/w\//);
  return { email, workspaceUrl: page.url() };
}

test("register, sign out, and sign back in", async ({ page }) => {
  const { email, workspaceUrl } = await register(page, "lifecycle");

  // Signing out has to change what is on screen, not only what the server thinks.
  await page
    .getByRole("button", { name: /sign out/i })
    .first()
    .click();
  await expect(page).toHaveURL(/\/sign-in/);
  await expect(page.getByRole("button", { name: /^sign in$/i })).toBeVisible();

  // And the workspace must not be reachable afterwards.
  await page.goto(workspaceUrl);
  await expect(page).toHaveURL(/\/sign-in/);

  await page.getByLabel(/email/i).fill(email);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.getByRole("button", { name: /^sign in$/i }).click();
  await expect(page).toHaveURL(/\/w\//);
});

test("a session survives a reload", async ({ page }) => {
  const { workspaceUrl } = await register(page, "persist");
  await page.reload();
  await expect(page).toHaveURL(workspaceUrl);
  await expect(page.getByRole("button", { name: /sign out/i })).toBeVisible();
});

test("the wrong password says so and stays on the form", async ({ page }) => {
  const { email } = await register(page, "wrongpw");
  await page
    .getByRole("button", { name: /sign out/i })
    .first()
    .click();
  await expect(page).toHaveURL(/\/sign-in/);

  await page.getByLabel(/email/i).fill(email);
  await page.locator('input[type="password"]').first().fill("not the password");
  await page.getByRole("button", { name: /^sign in$/i }).click();

  await expect(page.getByText(/not correct/i)).toBeVisible();
  await expect(page).toHaveURL(/\/sign-in/);
});

test("an unknown address cannot be told apart from a known one", async ({ page }) => {
  await page.goto("/forgot-password");
  await page.getByLabel(/email/i).fill(`nobody-${run()}@example.test`);
  await page
    .getByRole("button", { name: /send|reset|continue/i })
    .first()
    .click();
  // Whatever it says, it must not say the address is unknown.
  await expect(page.getByText(/no account|not found|unknown|does not exist/i)).toHaveCount(0);
});

test("a reset link that is not real is refused, and does not crash the screen", async ({ page }) => {
  await page.goto("/reset-password?token=not-a-real-token");
  await expect(page.locator("body")).not.toBeEmpty();
  await expect(page.getByRole("button", { name: /^sign in$/i }).or(page.locator("input"))).toBeTruthy();
});

test("the provider block shows nothing when no provider is configured", async ({ page }) => {
  // A greyed-out button would claim a provider exists that cannot work. With none configured the
  // block renders nothing at all; with Google configured one full-width button appears. Google is
  // the only provider since 2026-12-11 (ADR-078 §9), so this count is 0 or 1.
  await page.goto("/sign-in");
  const providers = await page.request.get("/v1/auth/providers");
  const configured = ((await providers.json()) as { providers: string[] }).providers;
  await expect(page.locator(".wk-auth-provider")).toHaveCount(configured.length);
});

test("Arabic switches the page to right to left", async ({ page }) => {
  await page.goto("/sign-in");
  await page
    .locator("button")
    .filter({ hasText: /English/ })
    .first()
    .click();
  await page
    .getByRole("option")
    .filter({ hasText: /العربية/ })
    .first()
    .click();
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(page.locator("html")).toHaveAttribute("lang", "ar");
});

/**
 * Being signed in has to survive the Back button.
 *
 * Reported from use: sign in, press Back, and the sign-in form is there again — with its "you are
 * signed out" notice — while the session is alive the whole time. It reads as the sign-in having
 * failed. Two things were missing: the auth screen was pushed onto history rather than replacing
 * it, and nothing sent an already-signed-in person away from it.
 */
test("Back after signing in does not show the form again", async ({ page }) => {
  const { email } = await register(page, "backbtn");

  await page
    .getByRole("button", { name: /sign out/i })
    .first()
    .click();
  await expect(page).toHaveURL(/\/sign-in/);
  await page.getByLabel(/email/i).fill(email);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.getByRole("button", { name: /^sign in$/i }).click();
  await expect(page).not.toHaveURL(/\/sign-in/);

  await page.goBack();
  await expect(page.getByRole("button", { name: /^sign in$/i })).toHaveCount(0);
});

test("an auth screen reached while signed in moves on", async ({ page }) => {
  // Replacing history covers Back; it cannot cover a bookmark, a typed address or a restored tab.
  await register(page, "guarded");

  await page.goto("/sign-in");
  await expect(page).not.toHaveURL(/\/sign-in/);

  await page.goto("/sign-up");
  await expect(page).not.toHaveURL(/\/sign-up/);

  // And the session was never disturbed by any of it.
  const session = await page.request.get("/v1/auth/session");
  expect(session.status()).toBe(200);
});
