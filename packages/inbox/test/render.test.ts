import { describe, expect, test } from "vitest";
import { renderBotMessage, toAgentPayload } from "../src/index";

describe("renderBotMessage", () => {
  test("text, and a choice that lists its options so a customer can answer with a number", () => {
    expect(renderBotMessage({ type: "text", text: "أهلا" })).toEqual({ kind: "text", body: "أهلا", options: [] });
    const choice = renderBotMessage({
      type: "choice",
      text: "تحب نكمل؟",
      options: [
        { label: "أيوه", value: "yes" },
        { label: "لا", value: "no" },
      ],
    });
    expect(choice?.body).toBe("تحب نكمل؟\n\n1. أيوه\n2. لا");
    expect(choice?.options).toEqual([
      { label: "أيوه", value: "yes" },
      { label: "لا", value: "no" },
    ]);
    expect(renderBotMessage({ type: "dropdown", text: "اختر", options: [{ label: "A" }] })?.options).toEqual([
      { label: "A", value: "A" },
    ]);
    expect(renderBotMessage({ type: "choice", text: "x", options: "nope" })?.options).toEqual([]);
  });

  test("an image keeps its caption, a file its name, a location its coordinates", () => {
    expect(renderBotMessage({ type: "image", url: "https://x.example/a.png", caption: "الصورة" })).toMatchObject({
      kind: "image",
      body: "الصورة",
      media: { url: "https://x.example/a.png" },
    });
    expect(
      renderBotMessage({ type: "file", url: "https://x.example/a.pdf", name: "a.pdf", mime: "application/pdf" })?.media,
    ).toEqual({ url: "https://x.example/a.pdf", name: "a.pdf", mime: "application/pdf" });
    expect(
      renderBotMessage({ type: "location", latitude: 30, longitude: 31, title: "المكتب", address: "القاهرة" }),
    ).toMatchObject({
      kind: "location",
      body: "المكتب\nالقاهرة",
      location: { latitude: 30, longitude: 31, title: "المكتب" },
    });
  });

  test("a card and a carousel become text with their links, and card buttons become options", () => {
    const card = renderBotMessage({
      type: "card",
      title: "الكورس",
      subtitle: "٣٠٠ جنيه",
      actions: [
        { type: "url", label: "التفاصيل", value: "https://x.example" },
        { type: "postback", label: "سجّل", value: "enrol" },
      ],
    });
    expect(card?.body).toBe("الكورس\n٣٠٠ جنيه\nالتفاصيل: https://x.example");
    expect(card?.options).toEqual([{ label: "سجّل", value: "enrol" }]);
    expect(renderBotMessage({ type: "carousel", items: [{ title: "A" }, { title: "B" }] })?.body).toBe("A\n\nB");
  });

  test("empty or unknown shapes render as nothing, never as garbage", () => {
    for (const bad of [
      null,
      "x",
      [],
      {},
      { type: "text", text: "" },
      { type: "image" },
      { type: "file" },
      { type: "location", latitude: "1" },
      { type: "custom", name: "x", data: {} },
    ]) {
      expect(renderBotMessage(bad as never)).toBeNull();
    }
  });
});

describe("toAgentPayload", () => {
  test("text, a location, a button reply and a media message without text", () => {
    expect(toAgentPayload({ kind: "text", body: "  مرحبا ", payload: {} })).toEqual({
      type: "text",
      text: "مرحبا",
      format: "plain",
    });
    expect(toAgentPayload({ kind: "location", body: null, payload: { latitude: 30, longitude: 31 } })).toEqual({
      type: "location",
      latitude: 30,
      longitude: 31,
    });
    expect(toAgentPayload({ kind: "interactive", body: "أيوه", payload: { postback: "yes" } })).toEqual({
      type: "postback",
      value: "yes",
      label: "أيوه",
    });
    expect(toAgentPayload({ kind: "contacts", body: null, payload: {} })).toEqual({
      type: "text",
      text: "[contacts]",
      format: "plain",
    });
    expect(toAgentPayload({ kind: "location", body: "x", payload: {} })).toMatchObject({ type: "text" });
  });

  test("a file is described as something the customer sent, and says when it was not read", () => {
    const say = (kind: string, understanding: string | null, over: object = {}) =>
      toAgentPayload({
        kind,
        body: null,
        payload: {},
        files: [{ fileName: "سيرة\nذاتية.pdf", understanding }],
        ...over,
      })["text"];
    expect(say("audio", "عايز أعرف السعر")).toBe("[The customer sent a voice note. What they said:]\nعايز أعرف السعر");
    expect(say("audio", null)).toContain("could not be heard");
    expect(say("image", null, { payload: { sticker: true } })).toBe("[The customer sent a sticker.]");
    expect(say("file", null)).toBe("[The customer sent a file: سيرة ذاتية.pdf. You cannot open it; a person can.]");
    expect(say("video", null, { body: "شوف ده" })).toBe(
      "[The customer sent a video. You cannot watch it; a person can.]\n\nشوف ده",
    );
  });
});
