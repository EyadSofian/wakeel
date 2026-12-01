import { AppError } from "@wakeel/contracts";
import { describe, expect, test } from "vitest";
import { mailtrapInbox, tokenFromBody } from "../src/email/mailtrap-inbox";
import { addressOf, createEmailService, mailtrapSandboxEmail } from "../src/email/transport";

/**
 * The Mailtrap sandbox transport and reader, with no network (ADR-066 email QA).
 *
 * What these guard is the shape of the requests and, above all, that the API token stays in a
 * header and out of every URL, body, error and serialised value. The end-to-end run against the
 * real sandbox is a separate, credential-gated test.
 */

const TOKEN = "mt_very_secret_token_value";

const fakeFetch = (replies: (Response | Error)[]) => {
  const calls: { url: string; init: RequestInit }[] = [];
  let i = 0;
  const fn = (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    const reply = replies[Math.min(i, replies.length - 1)];
    if (reply === undefined) throw new Error("the fake fetch ran out of replies");
    i++;
    // Cloned, because a Response body reads once and a polling caller asks repeatedly.
    return reply instanceof Error ? Promise.reject(reply) : Promise.resolve(reply.clone());
  };
  return { fn: fn as unknown as typeof globalThis.fetch, calls };
};
const ok = (body = "{}") => new Response(body, { status: 200 });
const status = (s: number) => new Response("{}", { status: s });
const noWait = () => Promise.resolve();
const at = <T>(items: readonly T[], index: number): T => {
  const item = items[index];
  if (item === undefined) throw new Error(`expected a value at ${index}`);
  return item;
};

const message = { to: "qa@example.test", subject: "Verify your email", html: "<p>hi</p>", text: "hi" };

describe("sandbox transport", () => {
  test("posts to the sandbox endpoint for the configured inbox", async () => {
    const f = fakeFetch([ok()]);
    await mailtrapSandboxEmail({
      apiToken: TOKEN,
      inboxId: "5062184",
      from: "Wakeelk Accounts <accounts@notify.wakeelk.org>",
      fetch: f.fn,
      wait: noWait,
    }).send(message);

    const call = at(f.calls, 0);
    expect(call.url).toBe("https://sandbox.api.mailtrap.io/api/send/5062184");
    const body = JSON.parse(String(call.init.body));
    expect(body).toMatchObject({
      from: { email: "accounts@notify.wakeelk.org", name: "Wakeelk Accounts" },
      to: [{ email: "qa@example.test" }],
      subject: "Verify your email",
    });
  });

  test("the token travels as a header, never in the URL or the body", async () => {
    const f = fakeFetch([ok()]);
    await mailtrapSandboxEmail({ apiToken: TOKEN, inboxId: "1", from: "a@b.test", fetch: f.fn, wait: noWait }).send(
      message,
    );
    const call = at(f.calls, 0);
    expect(call.url).not.toContain(TOKEN);
    expect(String(call.init.body)).not.toContain(TOKEN);
    expect((call.init.headers as Record<string, string>)["api-token"]).toBe(TOKEN);
  });

  test("a failure reports the status and leaks no token", async () => {
    const f = fakeFetch([status(401)]);
    const error = await mailtrapSandboxEmail({
      apiToken: TOKEN,
      inboxId: "1",
      from: "a@b.test",
      fetch: f.fn,
      wait: noWait,
    })
      .send(message)
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AppError);
    const serialised = `${String(error)} ${JSON.stringify(error)}`;
    expect(serialised).not.toContain(TOKEN);
    expect(serialised).toContain("401");
  });

  test("retries a 5xx and gives up cleanly", async () => {
    const f = fakeFetch([status(500)]);
    await expect(
      mailtrapSandboxEmail({
        apiToken: TOKEN,
        inboxId: "1",
        from: "a@b.test",
        fetch: f.fn,
        wait: noWait,
        attempts: 2,
      }).send(message),
    ).rejects.toBeInstanceOf(AppError);
    expect(f.calls).toHaveLength(2);
  });

  test("reports itself ready", () => {
    const service = mailtrapSandboxEmail({ apiToken: TOKEN, inboxId: "1", from: "a@b.test" });
    expect(service.readiness()).toEqual({ ready: true, transport: "mailtrap-sandbox" });
    expect(service.name).toBe("mailtrap-sandbox");
  });
});

describe("the production chooser is untouched", () => {
  test("a configured deployment still gets Resend", () => {
    const service = createEmailService({ resendApiKey: "re_x", from: "Wakeelk <a@b.test>" });
    expect(service.name).toBe("resend");
    expect(service.readiness()).toEqual({ ready: true, transport: "resend" });
  });

  test("Mailtrap settings do not divert production sending", () => {
    // Nothing in createEmailService reads a Mailtrap variable; only a test runtime builds that
    // transport, which is what keeps live sending exactly as it was.
    process.env["MAILTRAP_API_TOKEN"] = "should-be-ignored";
    try {
      expect(createEmailService({ resendApiKey: "re_x", from: "a@b.test" }).name).toBe("resend");
    } finally {
      process.env["MAILTRAP_API_TOKEN"] = undefined;
    }
  });
});

describe("addressOf", () => {
  test.each([
    [
      "Wakeelk Accounts <accounts@notify.wakeelk.org>",
      { email: "accounts@notify.wakeelk.org", name: "Wakeelk Accounts" },
    ],
    ["<a@b.test>", { email: "a@b.test" }],
    ["a@b.test", { email: "a@b.test" }],
    ['"Quoted Name" <q@b.test>', { email: "q@b.test", name: "Quoted Name" }],
  ])("%s", (input, expected) => {
    expect(addressOf(input)).toEqual(expected);
  });
});

describe("inbox reader", () => {
  const inbox = (replies: (Response | Error)[]) => {
    const f = fakeFetch(replies);
    return { inbox: mailtrapInbox({ apiToken: TOKEN, accountId: "99", inboxId: "5062184", fetch: f.fn }), f };
  };

  test("lists messages newest first", async () => {
    const { inbox: box } = inbox([
      ok(
        JSON.stringify([
          { id: 1, subject: "older", to_email: "a@b.test", from_email: "x@y.test", sent_at: "2026-01-01" },
          { id: 2, subject: "newer", to_email: "a@b.test", from_email: "x@y.test", sent_at: "2026-01-02" },
        ]),
      ),
    ]);
    const messages = await box.list();
    expect(messages.map((m) => m.id)).toEqual([2, 1]);
    expect(at(messages, 0).subject).toBe("newer");
  });

  test("the token is a header on every call", async () => {
    const { inbox: box, f } = inbox([ok("[]")]);
    await box.list();
    const call = at(f.calls, 0);
    expect(call.url).not.toContain(TOKEN);
    expect((call.init.headers as Record<string, string>)["api-token"]).toBe(TOKEN);
  });

  test("a failed read reports the status only", async () => {
    const { inbox: box } = inbox([status(403)]);
    await expect(box.list()).rejects.toThrow(/403/);
    await expect(box.list()).rejects.not.toThrow(new RegExp(TOKEN));
  });

  test("waitFor gives up with a message that says what it saw", async () => {
    const { inbox: box } = inbox([ok("[]")]);
    await expect(box.waitFor("nobody@example.test", { timeoutMs: 50, pollMs: 10 })).rejects.toThrow(
      /No message for nobody@example.test/,
    );
  });
});

describe("tokenFromBody", () => {
  test.each([
    ["https://wakeelk.org/verify-email?token=abc123", "abc123"],
    ["go to https://wakeelk.org/reset-password?token=xyz-789 now", "xyz-789"],
    ['<a href="https://wakeelk.org/reset-password?token=inhtml">reset</a>', "inhtml"],
    ["https://wakeelk.org/verify-email?callbackURL=x&token=second", "second"],
  ])("finds the token in %s", (body, expected) => {
    expect(tokenFromBody(body)).toBe(expected);
  });

  test("percent-encoding is undone", () => {
    expect(tokenFromBody("https://x.test/?token=a%2Bb")).toBe("a+b");
  });

  test("a body with no token is an error, not an empty string", () => {
    expect(() => tokenFromBody("no link here")).toThrow(/No token/);
  });
});
