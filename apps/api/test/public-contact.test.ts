import { memoryEmail } from "@wakeel/auth";
import { createLogger } from "@wakeel/telemetry";
import { describe, expect, test } from "vitest";
import { buildApp } from "../src/app";

const SITE = "https://wakeelk.org";
const valid = {
  name: "Mona Adel",
  email: "mona@example.com",
  company: "Example Co",
  topic: "demo",
  message: "Hello <b>team</b>, we would like a demo.",
  website: "",
};

function setup(allowance = 5) {
  const email = memoryEmail();
  const seen = new Map<string, number>();
  const app = buildApp({
    role: "studio",
    logger: createLogger({ service: "api", level: "silent" }),
    publicContact: {
      email,
      to: "contact@wakeelk.org",
      allowedOrigins: [SITE],
      allow: async (key) => {
        const n = (seen.get(key) ?? 0) + 1;
        seen.set(key, n);
        return n <= allowance;
      },
    },
  });
  const post = (body: unknown, origin: string | null = SITE) =>
    app.inject({
      method: "POST",
      url: "/v1/public/contact",
      payload: body as object,
      ...(origin === null ? {} : { headers: { origin } }),
    });
  return { app, email, post };
}

describe("POST /v1/public/contact", () => {
  test("delivers the message to our inbox with the visitor as reply-to", async () => {
    const { email, post } = setup();
    const res = await post(valid);
    expect(res.statusCode).toBe(202);
    expect(email.sent).toHaveLength(1);
    const sent = email.sent[0];
    expect(sent?.to).toBe("contact@wakeelk.org");
    expect(sent?.replyTo).toBe("mona@example.com");
    expect(sent?.subject).toBe("Website: Book a demo");
  });

  test("escapes the visitor's text in the HTML body", async () => {
    const { email, post } = setup();
    await post(valid);
    expect(email.sent[0]?.html).toContain("&lt;b&gt;team&lt;/b&gt;");
    expect(email.sent[0]?.html).not.toContain("<b>team</b>");
  });

  test("never puts the visitor's text in the subject", async () => {
    const { email, post } = setup();
    await post({ ...valid, name: "x\r\nBcc: evil@example.com", company: "Subject: hacked" });
    expect(email.sent[0]?.subject).toBe("Website: Book a demo");
  });

  test("a filled honeypot looks successful and sends nothing", async () => {
    const { email, post } = setup();
    const res = await post({ ...valid, website: "https://spam.example" });
    expect(res.statusCode).toBe(202);
    expect(email.sent).toHaveLength(0);
  });

  test("refuses a request from another origin or none", async () => {
    const { email, post } = setup();
    expect((await post(valid, "https://evil.example")).statusCode).toBe(403);
    expect((await post(valid, null)).statusCode).toBe(403);
    expect(email.sent).toHaveLength(0);
  });

  test("rejects an invalid body with a problem document", async () => {
    const { email, post } = setup();
    expect((await post({ ...valid, email: "not-an-email" })).statusCode).toBe(400);
    expect((await post({ ...valid, message: "" })).statusCode).toBe(400);
    expect((await post({ ...valid, topic: "other-thing" })).statusCode).toBe(400);
    expect(email.sent).toHaveLength(0);
  });

  test("stops an address after its allowance", async () => {
    const { email, post } = setup(2);
    expect((await post(valid)).statusCode).toBe(202);
    expect((await post(valid)).statusCode).toBe(202);
    expect((await post(valid)).statusCode).toBe(429);
    expect(email.sent).toHaveLength(2);
  });
});
