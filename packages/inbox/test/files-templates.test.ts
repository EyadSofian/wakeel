import { describe, expect, test } from "vitest";
import { earlierParts, fillTemplate, partKey, planReply, readable, readTemplate, refuseFile } from "../src/index";

const MB = 1024 * 1024;
const jpg = { id: "a", mimeType: "image/jpeg" };
const voice = { id: "b", mimeType: "audio/ogg; codecs=opus" };
const pdf = { id: "c", mimeType: "application/pdf" };

describe("what a channel accepts", () => {
  test.each([
    ["whatsapp", "image/jpeg", 5 * MB, null],
    ["whatsapp", "image/jpeg", 5 * MB + 1, { code: "too_large", maxMb: 5 }],
    ["whatsapp", "image/webp", 10, { code: "type_not_allowed" }],
    ["whatsapp", "audio/ogg; codecs=opus", 10, null],
    ["whatsapp", "application/x-msdownload", 10, { code: "type_not_allowed" }],
    ["whatsapp", "image/svg+xml", 10, { code: "type_not_allowed" }],
    ["web_chat", "application/pdf", 10 * MB, null],
    ["web_chat", "application/msword", 10, { code: "type_not_allowed" }],
    ["web_chat", "video/mp4", 10, { code: "type_not_allowed" }],
    ["telegram", "image/jpeg", 10, { code: "not_supported" }],
  ] as const)("%s, %s, %i bytes", (kind, mime, size, want) => {
    expect(refuseFile(kind, mime, size)).toEqual(want);
  });
});

describe("splitting a reply", () => {
  test("text only is one message", () => {
    expect(planReply("whatsapp", "أهلا", [])).toEqual([{ kind: "text", body: "أهلا" }]);
  });

  test("the text is the first file's caption, and every file is its own message", () => {
    expect(planReply("whatsapp", "الجدول", [jpg, pdf])).toEqual([
      { kind: "image", body: "الجدول", file: jpg },
      { kind: "file", body: null, file: pdf },
    ]);
  });

  test("the text goes first on its own when it cannot be a caption", () => {
    const own = (channel: "messenger" | "whatsapp", body: string, file: typeof jpg) =>
      planReply(channel, body, [file]).map((p) => [p.kind, p.body]);
    expect(own("messenger", "hi", jpg)).toEqual([
      ["text", "hi"],
      ["image", null],
    ]);
    expect(own("whatsapp", "hi", voice)).toEqual([
      ["text", "hi"],
      ["audio", null],
    ]);
    const long = "x".repeat(1025);
    expect(own("whatsapp", long, jpg)).toEqual([
      ["text", long],
      ["image", null],
    ]);
  });

  test("a part knows the parts before it", () => {
    expect([0, 1, 2].map((i) => partKey("key-12345", i))).toEqual(["key-12345", "key-12345#1", "key-12345#2"]);
    expect(earlierParts("key-12345")).toEqual([]);
    expect(earlierParts("key-12345#2")).toEqual(["key-12345", "key-12345#1"]);
  });
});

test("only pictures and speech are read for the agent", () => {
  expect(
    ["image/jpeg", "image/*", "audio/ogg; codecs=opus", "audio/amr", "video/mp4", "application/pdf"].map(readable),
  ).toEqual(["image", "image", "audio", null, null, null]);
});

const template = (components: Record<string, unknown>[], named = false) =>
  readTemplate({ id: "1", name: "t", language: "ar", category: "utility", status: "approved", named, components });

describe("WhatsApp templates", () => {
  test("numbered values are ordered by number and carry Meta's examples", () => {
    const t = template([
      { type: "HEADER", format: "TEXT", text: "تذكير" },
      {
        type: "BODY",
        text: "ميعادك {{2}} يا {{1}}، نستناك {{2}}",
        example: { body_text: [["منى", "الخميس"]] },
      },
      { type: "FOOTER", text: "Engosoft" },
      { type: "BUTTONS", buttons: [{ type: "QUICK_REPLY", text: "تأكيد" }] },
    ]);
    expect(t.unsupported).toBeNull();
    expect(t.buttons).toEqual(["تأكيد"]);
    expect(t.variables).toEqual([
      { key: "1", example: "منى" },
      { key: "2", example: "الخميس" },
    ]);
    expect(fillTemplate(t, { "1": "سارة", "2": "الأحد\n الساعة 5" })).toEqual({
      ok: true,
      text: "تذكير\n\nميعادك الأحد الساعة 5 يا سارة، نستناك الأحد الساعة 5\n\nEngosoft",
      params: ["سارة", "الأحد الساعة 5"],
    });
    expect(fillTemplate(t, { "1": "سارة", "2": "  " })).toEqual({ ok: false, missing: ["2"] });
  });

  test("named values keep their names", () => {
    const t = template(
      [
        {
          type: "BODY",
          text: "Order {{order_number}} for {{name}}",
          example: { body_text_named_params: [{ param_name: "name", example: "Mona" }] },
        },
      ],
      true,
    );
    expect(t.variables).toEqual([
      { key: "order_number", example: null },
      { key: "name", example: "Mona" },
    ]);
  });

  test("a value that looks like a replacement pattern is sent as typed", () => {
    const t = template([{ type: "BODY", text: "Hi {{1}}" }]);
    expect(fillTemplate(t, { "1": "$& {{1}}" })).toMatchObject({ text: "Hi $& {{1}}" });
  });

  test.each([
    [{ type: "HEADER", format: "IMAGE" }, "header_media"],
    [{ type: "HEADER", format: "TEXT", text: "Hi {{1}}" }, "header_variable"],
    [{ type: "BUTTONS", buttons: [{ type: "URL", text: "Pay", url: "https://x.test/{{1}}" }] }, "button_variable"],
    [{ type: "BUTTONS", buttons: [{ type: "OTP", text: "Copy" }] }, "button_variable"],
    [{ type: "CAROUSEL" }, "component"],
  ])("%j is listed with the reason it cannot be sent", (component, why) => {
    expect(template([{ type: "BODY", text: "x" }, component]).unsupported).toBe(why);
  });
});
