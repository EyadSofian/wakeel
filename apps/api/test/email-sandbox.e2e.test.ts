import { mailtrapInbox, mailtrapSandboxEmail, tokenFromBody } from "@wakeel/auth";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { STUDIO, type Stack, signUp, startStack, uniqueEmail } from "./stack";

/**
 * The account lifecycle against a real Mailtrap sandbox (ADR-066 email QA).
 *
 * This is the one test that actually sends: the api generates the message, Mailtrap accepts it,
 * the message is read back out of the sandbox, and the link inside it is redeemed against the
 * running api. Nothing reaches a person — a sandbox has no onward delivery — so this proves the
 * flow end to end without proving anything about Resend, which is a separate gate.
 *
 * It runs only when the credentials are present in the environment:
 *
 *   MAILTRAP_API_TOKEN   the sandbox API token
 *   MAILTRAP_ACCOUNT_ID  the Mailtrap account id
 *   MAILTRAP_INBOX_ID    5062184, the "Wakeelk Auth QA" sandbox
 *
 * Without them the suite skips rather than failing, so a normal `pnpm check` is unaffected and
 * nobody has to hold a secret to run the rest of the tests. Credentials come from the
 * environment only: never a file in this repository, never a default in this code.
 */

const token = process.env["MAILTRAP_API_TOKEN"];
const accountId = process.env["MAILTRAP_ACCOUNT_ID"];
const inboxId = process.env["MAILTRAP_INBOX_ID"];
const configured = Boolean(token && accountId && inboxId);

const PASSWORD = "correct horse battery";
const FROM = "Wakeelk Accounts <accounts@notify.wakeelk.org>";

let stack: Stack;

beforeAll(async () => {
  if (!configured) return;
  stack = await startStack({
    // The only difference from every other suite: mail leaves the process, into the sandbox.
    email: mailtrapSandboxEmail({ apiToken: token as string, inboxId: inboxId as string, from: FROM }),
  });
}, 180_000);

afterAll(async () => {
  await stack?.stop();
});

const inbox = () =>
  mailtrapInbox({ apiToken: token as string, accountId: accountId as string, inboxId: inboxId as string });

const post = (url: string, payload: Record<string, unknown>, headers: Record<string, string> = {}) =>
  stack.app.inject({ method: "POST", url, payload, headers: { origin: STUDIO, ...headers } });

describe.skipIf(!configured)("email verification through the sandbox", () => {
  test("the message arrives, and its link verifies the account once", async () => {
    const box = inbox();
    const user = await signUp(stack.app, uniqueEmail());

    const sent = await post("/v1/auth/email/send-verification", {}, { cookie: user.cookie, "x-csrf-token": user.csrf });
    expect(sent.statusCode, sent.body).toBe(202);

    const captured = await box.waitFor(user.email);
    expect(captured.subject.toLowerCase()).toContain("confirm");
    expect(captured.from).toContain("accounts@notify.wakeelk.org");

    const body = await box.text(captured.id);
    expect(body).toContain(STUDIO);
    const link = tokenFromBody(body);

    expect((await post("/v1/auth/email/verify", { token: link })).statusCode).toBe(204);

    const session = await stack.app.inject({
      method: "GET",
      url: "/v1/auth/session",
      headers: { cookie: user.cookie },
    });
    expect(session.json().user.emailVerified).toBe(true);
  }, 120_000);

  test("a tampered token from the same message is refused", async () => {
    const box = inbox();
    const user = await signUp(stack.app, uniqueEmail());
    await post("/v1/auth/email/send-verification", {}, { cookie: user.cookie, "x-csrf-token": user.csrf });
    const captured = await box.waitFor(user.email);
    const link = tokenFromBody(await box.text(captured.id));

    const tampered = `${link.slice(0, -1)}${link.endsWith("a") ? "b" : "a"}`;
    const res = await post("/v1/auth/email/verify", { token: tampered });
    expect(res.statusCode).toBe(400);
    expect(res.json().code).toBe("verification_link_invalid");
  }, 120_000);
});

describe.skipIf(!configured)("password reset through the sandbox", () => {
  test("the link resets the password, kills old sessions, and works once", async () => {
    const box = inbox();
    const user = await signUp(stack.app, uniqueEmail());

    expect((await post("/v1/auth/password/forgot", { email: user.email })).statusCode).toBe(202);

    const captured = await box.waitFor(user.email);
    expect(captured.subject.toLowerCase()).toContain("password");
    const body = await box.text(captured.id);
    expect(body).toContain(`${STUDIO}/reset-password?token=`);
    const link = tokenFromBody(body);

    const newPassword = "a completely different password";
    expect((await post("/v1/auth/password/reset", { token: link, password: newPassword })).statusCode).toBe(204);

    // The session that existed before the reset is gone.
    const old = await stack.app.inject({ method: "GET", url: "/v1/auth/session", headers: { cookie: user.cookie } });
    expect(old.statusCode, "a session from before the reset must not survive").toBe(401);

    // The new password works and the old one does not.
    expect((await post("/v1/auth/sign-in", { email: user.email, password: newPassword })).statusCode).toBe(200);
    expect((await post("/v1/auth/sign-in", { email: user.email, password: PASSWORD })).statusCode).toBe(401);

    // And the link is spent.
    const replay = await post("/v1/auth/password/reset", { token: link, password: "yet another password" });
    expect(replay.statusCode).toBe(400);
    expect(replay.json().code).toBe("reset_link_invalid");
  }, 120_000);

  test("an address with no account produces no message at all", async () => {
    const box = inbox();
    const before = (await box.list()).length;
    const unknown = uniqueEmail();

    expect((await post("/v1/auth/password/forgot", { email: unknown })).statusCode).toBe(202);
    // Give it longer than delivery would need, then confirm nothing arrived.
    await new Promise((r) => setTimeout(r, 8_000));

    const after = await box.list();
    expect(after.filter((m) => m.to.toLowerCase() === unknown.toLowerCase())).toHaveLength(0);
    expect(after.length, "no message should have been generated").toBe(before);
  }, 60_000);
});

describe("the gate itself", () => {
  test(
    configured ? "credentials are present, so the sandbox tests ran" : "no credentials, so they were skipped",
    () => {
      // Visible in every run, so a skipped suite is never mistaken for a passing one.
      expect(typeof configured).toBe("boolean");
    },
  );
});
