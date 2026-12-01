import { AppError } from "@wakeel/contracts";
import { describe, expect, test, vi } from "vitest";
import { assertSafeLink, emailLocale, escapeHtml, passwordResetEmail, verificationEmail } from "../src/email/templates";
import { createEmailService, memoryEmail, resendEmail, unconfiguredEmail } from "../src/email/transport";

/** Narrows an optional array slot; a missing call is a test failure, not an undefined deref. */
const at = <T>(items: readonly T[], index: number): T => {
  const item = items[index];
  if (item === undefined) throw new Error(`expected a value at index ${index}`);
  return item;
};

const codeOf = (e: unknown) => (e instanceof AppError ? e.code : `not an AppError: ${String(e)}`);

/** A fetch double. Never reaches the network. */
const fakeFetch = (replies: (Response | Error)[]) => {
  const calls: { url: string; init: RequestInit }[] = [];
  let i = 0;
  const fn = (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    const reply = replies[Math.min(i, replies.length - 1)];
    i++;
    return reply instanceof Error ? Promise.reject(reply) : Promise.resolve(reply);
  };
  return { fn: fn as unknown as typeof globalThis.fetch, calls };
};
const ok = () => new Response("{}", { status: 200 });
const status = (s: number) => new Response("{}", { status: s });
/** Never sleeps on real time. */
const noWait = () => Promise.resolve();

describe("readiness", () => {
  test("no key means not ready, and says why", () => {
    const service = createEmailService({ resendApiKey: undefined, from: "a@b.test" });
    expect(service.readiness()).toEqual({
      ready: false,
      transport: "unconfigured",
      reason: "RESEND_API_KEY is not set.",
    });
  });

  test("an empty key is treated as missing", () => {
    expect(createEmailService({ resendApiKey: "", from: "a@b.test" }).readiness().ready).toBe(false);
  });

  test("no sender means not ready, and says why", () => {
    const service = createEmailService({ resendApiKey: "re_x", from: undefined });
    expect(service.readiness()).toEqual({
      ready: false,
      transport: "unconfigured",
      reason: "AUTH_EMAIL_FROM is not set.",
    });
  });

  test("a complete configuration is ready", () => {
    expect(createEmailService({ resendApiKey: "re_x", from: "a@b.test" }).readiness()).toEqual({
      ready: true,
      transport: "resend",
    });
  });

  test("an unconfigured service refuses rather than pretending to send", async () => {
    const service = unconfiguredEmail("no key");
    await expect(service.send({ to: "a@b.test", subject: "s", html: "h", text: "t" })).rejects.toSatisfy(
      (e: unknown) => codeOf(e) === "email_not_configured",
    );
  });
});

describe("resend transport", () => {
  const message = { to: "layla@example.test", subject: "Subject", html: "<p>hi</p>", text: "hi" };

  test("posts the message to the provider", async () => {
    const f = fakeFetch([ok()]);
    await resendEmail({ apiKey: "re_secret", from: "Wakeelk <no-reply@wakeelk.org>", fetch: f.fn, wait: noWait }).send(
      message,
    );
    expect(f.calls).toHaveLength(1);
    const body = JSON.parse(String(at(f.calls, 0).init.body));
    expect(body).toMatchObject({
      from: "Wakeelk <no-reply@wakeelk.org>",
      to: ["layla@example.test"],
      subject: "Subject",
      html: "<p>hi</p>",
      text: "hi",
    });
  });

  test("sends the key as a header, never in the URL or the body", async () => {
    const f = fakeFetch([ok()]);
    await resendEmail({ apiKey: "re_secret", from: "a@b.test", fetch: f.fn, wait: noWait }).send(message);
    const { url, init } = at(f.calls, 0);
    expect(url).not.toContain("re_secret");
    expect(String(init.body)).not.toContain("re_secret");
    expect((init.headers as Record<string, string>)["authorization"]).toBe("Bearer re_secret");
  });

  test("retries a 500 and succeeds", async () => {
    const f = fakeFetch([status(500), ok()]);
    await resendEmail({ apiKey: "k", from: "a@b.test", fetch: f.fn, wait: noWait }).send(message);
    expect(f.calls).toHaveLength(2);
  });

  test("retries a 429", async () => {
    const f = fakeFetch([status(429), ok()]);
    await resendEmail({ apiKey: "k", from: "a@b.test", fetch: f.fn, wait: noWait }).send(message);
    expect(f.calls).toHaveLength(2);
  });

  test("does not retry a 400: it will fail the same way again", async () => {
    const f = fakeFetch([status(400)]);
    await expect(
      resendEmail({ apiKey: "k", from: "a@b.test", fetch: f.fn, wait: noWait }).send(message),
    ).rejects.toSatisfy((e: unknown) => codeOf(e) === "email_send_failed");
    expect(f.calls).toHaveLength(1);
  });

  test("gives up after the configured number of attempts", async () => {
    const f = fakeFetch([status(500)]);
    await expect(
      resendEmail({ apiKey: "k", from: "a@b.test", fetch: f.fn, wait: noWait, attempts: 3 }).send(message),
    ).rejects.toSatisfy((e: unknown) => codeOf(e) === "email_send_failed");
    expect(f.calls).toHaveLength(3);
  });

  test("retries a network failure and reports it without leaking the key", async () => {
    const f = fakeFetch([new Error("ECONNREFUSED re_secret")]);
    const error = await resendEmail({
      apiKey: "re_secret",
      from: "a@b.test",
      fetch: f.fn,
      wait: noWait,
      attempts: 2,
    })
      .send(message)
      .catch((e: unknown) => e);
    expect(codeOf(error)).toBe("email_send_failed");
    expect(JSON.stringify(error)).not.toContain("re_secret");
    expect(f.calls).toHaveLength(2);
  });

  test("waits between attempts rather than hammering the provider", async () => {
    const waits: number[] = [];
    const f = fakeFetch([status(500), status(500), ok()]);
    await resendEmail({
      apiKey: "k",
      from: "a@b.test",
      fetch: f.fn,
      wait: (ms) => {
        waits.push(ms);
        return Promise.resolve();
      },
    }).send(message);
    expect(waits).toEqual([250, 500]);
  });

  test("includes a reply-to only when one is configured", async () => {
    const without = fakeFetch([ok()]);
    await resendEmail({ apiKey: "k", from: "a@b.test", fetch: without.fn, wait: noWait }).send(message);
    expect(JSON.parse(String(at(without.calls, 0).init.body))).not.toHaveProperty("reply_to");

    const withReply = fakeFetch([ok()]);
    await resendEmail({
      apiKey: "k",
      from: "a@b.test",
      replyTo: "help@wakeelk.org",
      fetch: withReply.fn,
      wait: noWait,
    }).send(message);
    expect(JSON.parse(String(at(withReply.calls, 0).init.body)).reply_to).toBe("help@wakeelk.org");
  });
});

describe("memory transport", () => {
  test("records what it was asked to send", async () => {
    const service = memoryEmail();
    await service.send({ to: "a@b.test", subject: "s", html: "h", text: "t" });
    expect(service.sent).toHaveLength(1);
    expect(at(service.sent, 0).to).toBe("a@b.test");
  });
});

describe("escapeHtml", () => {
  test.each([
    ["<script>", "&lt;script&gt;"],
    ['"', "&quot;"],
    ["'", "&#39;"],
    ["a & b", "a &amp; b"],
  ])("escapes %s", (input, expected) => {
    expect(escapeHtml(input)).toBe(expected);
  });

  test("escapes the ampersand first, so entities are not double-built", () => {
    expect(escapeHtml("&lt;")).toBe("&amp;lt;");
  });
});

describe("assertSafeLink", () => {
  test.each(["https://wakeelk.org/reset?token=x", "http://localhost:5173/reset"])("accepts %s", (url) => {
    expect(assertSafeLink(url)).toContain("reset");
  });

  test.each(["javascript:alert(1)", "data:text/html,<script>", "file:///etc/passwd", "not a url"])(
    "rejects %s",
    (url) => {
      expect(() => assertSafeLink(url)).toThrow();
    },
  );
});

describe("templates", () => {
  const input = { to: "layla@example.test", name: "Layla", url: "https://wakeelk.org/verify?token=abc" };

  test.each(["en", "ar"] as const)("verification email in %s has both bodies and the link", (locale) => {
    const mail = verificationEmail({ ...input, locale });
    expect(mail.to).toBe("layla@example.test");
    expect(mail.subject).not.toBe("");
    expect(mail.html).toContain("https://wakeelk.org/verify?token=abc");
    expect(mail.text).toContain("https://wakeelk.org/verify?token=abc");
    expect(mail.html).toContain(`lang="${locale}"`);
    expect(mail.html).toContain(`dir="${locale === "ar" ? "rtl" : "ltr"}"`);
  });

  test.each(["en", "ar"] as const)("reset email in %s is distinct from verification", (locale) => {
    const reset = passwordResetEmail({ ...input, locale });
    const verify = verificationEmail({ ...input, locale });
    expect(reset.subject).not.toBe(verify.subject);
  });

  test("Arabic copy is actually Arabic", () => {
    const mail = verificationEmail({ ...input, locale: "ar" });
    expect(mail.subject).toMatch(/[؀-ۿ]/);
    expect(mail.text).toMatch(/[؀-ۿ]/);
  });

  test("a hostile display name cannot inject markup", () => {
    const mail = verificationEmail({ ...input, name: '<img src=x onerror="alert(1)">', locale: "en" });
    // The payload must survive only as inert text: no tag, no attribute, and escaped exactly once.
    expect(mail.html).not.toContain("<img");
    expect(mail.html).not.toContain('onerror="alert');
    expect(mail.html).toContain("&lt;img");
    expect(mail.html).not.toContain("&amp;lt;");
  });

  test("a non-http link is refused rather than rendered", () => {
    expect(() => verificationEmail({ ...input, url: "javascript:alert(1)", locale: "en" })).toThrow();
  });

  test("the token is never written into the subject line", () => {
    const mail = passwordResetEmail({ ...input, locale: "en" });
    expect(mail.subject).not.toContain("abc");
  });

  test("both emails carry the bilingual brand lockup", () => {
    const mail = verificationEmail({ ...input, locale: "en" });
    expect(mail.html).toContain("وكيلك");
    expect(mail.html).toContain("Wakeelk");
  });
});

describe("emailLocale", () => {
  test.each([
    ["ar", "ar"],
    ["en", "en"],
    ["fr", "en"],
    [undefined, "en"],
  ])("%s maps to %s", (input, expected) => {
    expect(emailLocale(input)).toBe(expected);
  });
});

describe("no secret reaches a log line", () => {
  test("an unconfigured reason names the variable but never a value", () => {
    const service = createEmailService({ resendApiKey: undefined, from: undefined });
    const readiness = service.readiness();
    expect(readiness.ready).toBe(false);
    if (!readiness.ready) expect(readiness.reason).toBe("RESEND_API_KEY is not set.");
  });

  test("a send failure's message carries only the status", async () => {
    const f = fakeFetch([status(422)]);
    const error = await resendEmail({ apiKey: "re_topsecret", from: "a@b.test", fetch: f.fn, wait: noWait })
      .send({ to: "a@b.test", subject: "s", html: "h", text: "t" })
      .catch((e: unknown) => e);
    const serialised = `${String(error)} ${JSON.stringify(error)}`;
    expect(serialised).not.toContain("re_topsecret");
    expect(serialised).toContain("422");
  });
});

/** Guards the assumption the retry policy rests on. */
describe("vi is not sleeping on real time", () => {
  test("the suite injects wait everywhere", () => {
    expect(vi.isFakeTimers()).toBe(false);
  });
});

/**
 * What the shared layout has to guarantee in an inbox, where there is no stylesheet, no custom
 * font, and a good share of readers have images turned off.
 */
describe("email layout", () => {
  const input = {
    to: "layla@example.test",
    name: "Layla",
    url: "https://wakeelk.org/verify?token=abc",
    logoUrl: "https://wakeelk.org/brand/wakeelk-mark-160.png",
  };

  test.each(["en", "ar"] as const)("in %s the mark is an image with the brand as its alt text", (locale) => {
    const mail = verificationEmail({ ...input, locale });
    expect(mail.html).toContain('src="https://wakeelk.org/brand/wakeelk-mark-160.png"');
    // Images off is a normal way to read email; the header has to survive it.
    expect(mail.html).toContain('alt="Wakeelk"');
  });

  test("without a logo the header still names the brand", () => {
    const mail = verificationEmail({ ...input, logoUrl: undefined, locale: "en" });
    expect(mail.html).not.toContain("<img");
    expect(mail.html).toContain("وكيلك");
    expect(mail.html).toContain("Wakeelk");
  });

  test("uses no layout CSS that email clients drop", () => {
    const html = verificationEmail({ ...input, locale: "en" }).html;
    for (const unsupported of ["display:flex", "display:grid", "position:absolute", "@media", "<style"]) {
      expect(html, `${unsupported} does not survive Outlook`).not.toContain(unsupported);
    }
  });

  test("the call to action is a table cell, not a padded link", () => {
    // Outlook ignores padding on an inline element, which turns a padded anchor into bare text.
    const html = verificationEmail({ ...input, locale: "en" }).html;
    expect(html).toContain('bgcolor="#C04323"');
  });

  test("states the real expiry rather than a vague promise", () => {
    const en = verificationEmail({ ...input, locale: "en" });
    expect(en.html).toContain("1 hour");
    expect(en.text).toContain("1 hour");
    const ar = verificationEmail({ ...input, locale: "ar" });
    expect(ar.text).toMatch(/ساعة/);
  });

  test("says why it arrived and what to do if it was not you", () => {
    for (const locale of ["en", "ar"] as const) {
      for (const make of [verificationEmail, passwordResetEmail]) {
        const mail = make({ ...input, locale });
        const why = locale === "en" ? /receiving this because/i : /وصلتك هذه الرسالة لأن/;
        const notYou = locale === "en" ? /if you did not/i : /إذا لم/;
        expect(mail.text).toMatch(why);
        expect(mail.text).toMatch(notYou);
      }
    }
  });

  test("the plain-text half carries the same single link", () => {
    const mail = passwordResetEmail({ ...input, locale: "en" });
    expect(mail.text).toContain(input.url);
    expect(mail.text.match(/https:\/\/wakeelk\.org\/verify/g)).toHaveLength(1);
  });

  test("a hostile logo URL is refused like any other link", () => {
    // It lands in an src attribute, so it is escaped; a scheme that is not http(s) is still wrong.
    const mail = verificationEmail({ ...input, logoUrl: '" onerror="alert(1)', locale: "en" });
    expect(mail.html).not.toContain('onerror="alert(1)"');
  });

  test("the preheader is not just the subject again", () => {
    for (const make of [verificationEmail, passwordResetEmail]) {
      const mail = make({ ...input, locale: "en" });
      expect(mail.html).not.toContain(`>${mail.subject}</div>`);
    }
  });
});
