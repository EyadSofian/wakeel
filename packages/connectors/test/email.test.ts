import { AppError } from "@wakeel/contracts";
import { describe, expect, test, vi } from "vitest";
import { checkCredentials, storedRequest } from "../src/credentials";
import { alertMail, documentMail, instantOf, inviteMail, prepareEmailAction } from "../src/email";
import { egressMailPort, mailNotSent } from "../src/mail";

/** ADR-130: what the e-mail cards write, and how a failed send is read. Only synthetic people here. */
const now = new Date("2026-12-22T10:00:00Z");
const request = {
  provider: "email" as const,
  name: "Support",
  host: "smtp.example.test",
  port: 465 as const,
  username: "bot@example.test",
  password: "fixture-password",
  fromEmail: "bot@example.test",
};
const http = async () => {
  throw new Error("no HTTP");
};

describe("the Word file", () => {
  const quiz = documentMail(
    {
      title: "نتيجة اختبار PMP",
      summary: "النتيجة **2/3**",
      sections: [
        { heading: "السؤال 1: <b>Scope</b>", text: "الإجابة الصحيحة: B\n- لأن Scope أولًا", mark: "correct" },
        { heading: "السؤال 2", text: '<script>alert("x")</script>', mark: "incorrect" },
      ],
    },
    now,
  );
  const file = Buffer.from(quiz.attachment?.content ?? "", "base64").toString("utf8");

  test("carries the whole text in the file, the page and the plain part, right to left", () => {
    for (const part of [file, quiz.html, quiz.text]) {
      expect(part).toContain("نتيجة اختبار PMP");
      expect(part).toContain("لأن Scope أولًا");
      expect(part).toContain("إجابة غير صحيحة");
    }
    expect(file).toContain('dir="rtl"');
    expect(file).toContain("<b>2/3</b>");
    expect(quiz.attachment?.fileName).toBe("نتيجة_اختبار_PMP.doc");
  });

  test("escapes everything a person or a model wrote", () => {
    expect(file).not.toMatch(/<script|<b>Scope/);
    expect(file).toContain("&lt;script&gt;");
  });

  test("an English file reads left to right", () => {
    const notes = documentMail({ title: "Notes", sections: [{ text: "One\nTwo" }] }, now);
    expect(notes.html).toContain('dir="ltr"');
  });
});

describe("the calendar invitation", () => {
  const options = { from: "bot@example.test", to: "karim@example.test", minutes: 60, uid: "u1", now };

  test.each([
    ["2027-01-10", "18:00", "Africa/Cairo", "2027-01-10T16:00:00.000Z"],
    ["2027-07-10", "18:00", "Africa/Cairo", "2027-07-10T15:00:00.000Z"],
    ["2027-07-10", "18:00", "Asia/Riyadh", "2027-07-10T15:00:00.000Z"],
  ])("%s %s in %s is %s", (date, time, zone, iso) => {
    expect(instantOf(date, time, zone)?.toISOString()).toBe(iso);
  });

  test("a day or an hour that does not exist is refused, never moved", () => {
    expect(instantOf("2027-02-30", "10:00", "Africa/Cairo")).toBeUndefined();
    expect(instantOf("2027-03-28", "02:30", "Europe/Berlin")).toBeUndefined();
  });

  test("writes one event in UTC with folded, escaped lines", () => {
    const mail = inviteMail(
      {
        title: "مذاكرة, PMP; الفصل 4",
        date: "2027-01-10",
        time: "18:00",
        description: `${"راجع ".repeat(30)}\nBEGIN:X`,
      },
      { ...options, timeZone: "Africa/Cairo" },
    );
    const ics = mail.invite ?? "";
    expect(ics).toContain("DTSTART:20270110T160000Z");
    expect(ics).toContain("DTEND:20270110T170000Z");
    expect(ics).toContain("SUMMARY:مذاكرة\\, PMP\\; الفصل 4");
    expect(ics).not.toMatch(/^BEGIN:X/m);
    for (const line of ics.split("\r\n")) expect(Buffer.byteLength(line)).toBeLessThanOrEqual(75);
  });

  test("a past time is refused", () => {
    expect(() =>
      inviteMail({ title: "x", date: "2026-12-01", time: "10:00" }, { ...options, timeZone: "Africa/Cairo" }),
    ).toThrow(expect.objectContaining({ code: "validation_failed" }));
  });
});

test("an alert leaves out what is unknown and escapes the rest", () => {
  const mail = alertMail({
    subject: "محادثة جديدة",
    rows: [
      { label: "الاسم", value: "<img src=x>" },
      { label: "التليفون", value: undefined },
    ],
    link: { label: "افتح", url: "https://chat.example.test/1" },
  });
  expect(mail.html).not.toContain("<img");
  expect(mail.text).not.toContain("التليفون");
  expect(mail.html).toContain('href="https://chat.example.test/1"');
});

test("a card bound to the account's address refuses one from the model", () => {
  const input = { title: "T", sections: [{ text: "x" }], email: "other@example.test" };
  expect(() => prepareEmailAction({ action: "send_document", fixed: { recipient: "user" } }, input)).toThrow(AppError);
  expect(prepareEmailAction({ action: "send_document", fixed: { recipient: "given" } }, input).given).toBe(
    "other@example.test",
  );
});

describe("connecting a mailbox", () => {
  test("signs in without a message, and keeps the password only among the secrets", async () => {
    const mail = vi.fn(async () => ({ accepted: 0, rejected: 0 }));
    const result = await checkCredentials(request, { http, mail, database: http });
    expect(mail).toHaveBeenCalledWith({
      host: request.host,
      port: 465,
      username: request.username,
      password: request.password,
    });
    if (!result.ok) throw new Error("expected a connection");
    expect(JSON.stringify(result.settings)).not.toContain(request.password);
    expect(storedRequest("email", "Support", result.settings, result.secrets)).toEqual(request);
  });

  test.each([
    [new AppError("mail_login_rejected"), "integration_credentials_rejected"],
    [new AppError("fetch_failed", { host: "x", message: "y" }), "integration_unreachable"],
  ])("a failure says what to fix", async (error, code) => {
    const mail = async () => {
      throw error;
    };
    expect(await checkCredentials(request, { http, mail, database: http })).toMatchObject({ ok: false, code });
  });
});

describe("the gateway client", () => {
  const port = (fetchImpl: typeof fetch) =>
    egressMailPort({ egressUrl: "http://egress.test", egressToken: "t", workspaceId: "ws_1", fetchImpl });
  const server = { host: "smtp.example.test", port: 465 as const, username: "u", password: "p" };
  const message = { from: { email: "a@b.test" }, to: ["c@d.test"], subject: "s", text: "t", html: "h" };
  const problem = (code: string, status: number) =>
    new Response(JSON.stringify({ type: "about:blank", title: "t", status, code, fix: "f", requestId: "req_1" }), {
      status,
    });

  test("a dropped answer after a send is uncertain, never retried blindly", async () => {
    const lost = port(async () => {
      throw new TypeError("socket closed");
    });
    const error = await lost(server, message).catch((e: unknown) => e);
    expect(error).toMatchObject({ code: "connector_write_uncertain" });
    expect(mailNotSent(error)).toBe(false);
    await expect(lost(server)).rejects.toMatchObject({ code: "integration_unreachable" });
  });

  test("a refusal keeps its code and may be tried again", async () => {
    const error = await port(async () => problem("mail_rejected", 502))(server, message).catch((e: unknown) => e);
    expect(error).toMatchObject({ code: "mail_rejected" });
    expect(mailNotSent(error)).toBe(true);
  });

  test("a sent message goes to the gateway with the workspace and reports who was accepted", async () => {
    const sent = vi.fn(async (_url: unknown, _init?: RequestInit) =>
      Response.json({ accepted: 1, rejected: 0 }, { status: 200 }),
    );
    expect(await port(sent as unknown as typeof fetch)(server, message)).toEqual({ accepted: 1, rejected: 0 });
    const [url, init] = sent.mock.calls[0] ?? [];
    expect(String(url)).toBe("http://egress.test/v1/mail");
    expect(new Headers(init?.headers).get("authorization")).toBe("Bearer t");
    expect(JSON.parse(String(init?.body))).toEqual({ workspaceId: "ws_1", server, message });
  });

  test.each([
    ["an unknown code", () => problem("some_new_code", 500)],
    ["a known code that does not say whether it was sent", () => problem("internal_error", 500)],
    ["a page that is not a problem document", () => new Response("<html>", { status: 502 })],
  ])("%s after a send is uncertain, and unreachable for a sign-in check", async (_name, answer) => {
    await expect(port(async () => answer())(server, message)).rejects.toMatchObject({
      code: "connector_write_uncertain",
    });
    await expect(port(async () => answer())(server)).rejects.toMatchObject({ code: "integration_unreachable" });
  });
});

describe("a card from its settings to the message", () => {
  const to = { from: "bot@example.test", to: "karim@example.test", uid: "u1", now };

  test("an invitation takes the card's zone and length, and says what was booked", () => {
    const card = prepareEmailAction(
      { action: "send_invite", fixed: { recipient: "user", timeZone: "Africa/Cairo", minutes: 45 } },
      { title: "Study session", date: "2027-01-10", time: "18:00" },
    );
    expect(card.given).toBeUndefined();
    const mail = card.build(to);
    expect(mail.invite).toContain("DTEND:20270110T164500Z");
    expect(mail.invite).not.toContain("DESCRIPTION");
    expect(card.result("karim@example.test")).toMatchObject({ sent: true, date: "2027-01-10", time: "18:00" });
  });

  test("a document names its file, even when the title has no letters", () => {
    const card = prepareEmailAction(
      { action: "send_document", fixed: { recipient: "user" } },
      { title: "???", sections: [{ text: "x" }] },
    );
    expect(card.build(to).attachment?.fileName).toBe("document.doc");
    expect(card.result("karim@example.test")).toEqual({
      sent: true,
      to: "karim@example.test",
      file: "Word document",
    });
  });

  test("settings that do not fit the action are refused", () => {
    expect(() => prepareEmailAction({ action: "send_invite", fixed: { recipient: "user", timeZone: 5 } }, {})).toThrow(
      AppError,
    );
  });

  test("a sender name is kept with the connection", async () => {
    const mail = async () => ({ accepted: 0, rejected: 0 });
    const result = await checkCredentials({ ...request, fromName: "Support team" }, { http, mail, database: http });
    expect(result).toMatchObject({ ok: true, settings: { fromName: "Support team" } });
  });
});
