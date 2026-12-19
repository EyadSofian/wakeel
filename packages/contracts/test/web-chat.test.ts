import { describe, expect, test } from "vitest";
import {
  canonicalJson,
  MAX_WIDGET_POPUPS,
  mergeWidget,
  SavedWidgetPopup,
  WebChatWidget,
  WIDGET_KEYS,
  WidgetPopup,
  widgetKeysOf,
} from "../src/web-chat";

const arabicPopup = {
  text: "عندك سؤال عن **{{course}}**؟ اسألني وأنا أرد عليك فورًا",
  ask: "عايز أعرف تفاصيل كورس Revit Architecture",
  askLabel: "اسأل",
  link: "https://engosoft.example/ar/courses/revit",
  linkLabel: "تفاصيل الكورس",
  showOn: ["/courses/"],
  excludeOn: ["/my/"],
  guestOnly: true,
  activeFrom: "2026-12-01",
  activeUntil: "2026-12-31T23:59:00Z",
  en: { text: "Questions about **{{course}}**? Ask me." },
};

describe("WidgetPopup and SavedWidgetPopup", () => {
  test("accept an Arabic popup with mixed-direction text, targeting and a schedule", () => {
    expect(SavedWidgetPopup.parse(arabicPopup)).toEqual(arabicPopup);
  });

  test.each([
    ["no text", { ask: "x" }, "text"],
    ["an http link", { text: "hi", link: "http://example.test/a" }, "link"],
    ["a javascript link", { text: "hi", link: "javascript:alert(1)" }, "link"],
    ["text over 500", { text: "ا".repeat(501) }, "text"],
    ["21 patterns", { text: "hi", showOn: Array.from({ length: 21 }, (_, i) => `/p${i}`) }, "showOn"],
  ])("refuse %s", (_name, popup, path) => {
    const result = SavedWidgetPopup.safeParse(popup);
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path[0]).toBe(path);
  });

  test.each([
    ["a date that is not ISO", { text: "hi", activeFrom: "31/12/2026" }, "activeFrom"],
    ["an end before the start", { text: "hi", activeFrom: "2026-12-31", activeUntil: "2026-12-01" }, "activeUntil"],
    ["guests and signed-in at once", { text: "hi", guestOnly: true, loggedInOnly: true }, "loggedInOnly"],
  ])("the saved schema refuses %s, which the reader tolerates", (_name, popup, path) => {
    expect(WidgetPopup.safeParse(popup).success).toBe(true);
    const result = SavedWidgetPopup.safeParse(popup);
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual([path]);
  });
});

describe("WebChatWidget", () => {
  test("accepts every field at its limit", () => {
    const widget = {
      title: "ماجد",
      subtitle: "مساعد إنجوسوفت الذكي",
      greeting: "أهلاً! أقدر أساعدك تختار كورس",
      color: "#0E7C7B",
      accentColor: "#EC4D25",
      theme: "dark",
      language: "ar",
      avatarUrl: "https://cdn.example.test/majed.png",
      starters: ["عايز كورس Revit", "Prices?", "المواعيد", "الشهادات"],
      cardLinkLabel: "التفاصيل",
      position: "left",
      popups: Array.from({ length: MAX_WIDGET_POPUPS }, () => arabicPopup),
      popupDelayMs: 0,
      popupRotateMs: 3_000,
      courseNameSelector: "h1.course-title",
    };
    expect(WebChatWidget.parse(widget)).toEqual(widget);
    expect(WebChatWidget.parse({})).toEqual({});
    expect(WebChatWidget.parse({ avatarUrl: "" })).toEqual({ avatarUrl: "" });
  });

  test.each([
    ["an unknown key", { origins: ["https://a.test"] }],
    ["a named colour", { color: "red" }],
    ["a short accent colour", { accentColor: "#e42" }],
    ["an unknown theme", { theme: "neon" }],
    ["five starters", { starters: ["a", "b", "c", "d", "e"] }],
    ["31 popups", { popups: Array.from({ length: 31 }, () => ({ text: "x" })) }],
    ["a rotation under 3 s", { popupRotateMs: 2_999 }],
    ["an http avatar", { avatarUrl: "http://cdn.example.test/a.png" }],
    ["another language", { language: "fr" }],
  ])("refuses %s", (_name, widget) => {
    expect(WebChatWidget.safeParse(widget).success).toBe(false);
  });

  test("names the failing popup field by its path", () => {
    const result = WebChatWidget.safeParse({ popups: [{ text: "ok" }, { text: "x", link: "http://a.test" }] });
    expect(result.error?.issues[0]?.path).toEqual(["popups", 1, "link"]);
  });
});

describe("mergeWidget and widgetKeysOf", () => {
  const stored = {
    title: "Old",
    popups: [{ text: "old" }],
    origins: ["https://engosoft.example"],
    desk: { kind: "chatwoot", baseUrl: "https://desk.example", accountId: 1, inboxId: 29 },
  };

  test("a save replaces the widget keys and keeps origins and desk", () => {
    expect(mergeWidget(stored, { title: "ماجد", starters: ["مرحبا"] })).toEqual({
      origins: stored.origins,
      desk: stored.desk,
      title: "ماجد",
      starters: ["مرحبا"],
    });
  });

  test("reads back only the widget keys", () => {
    expect(widgetKeysOf(stored)).toEqual({ title: "Old", popups: [{ text: "old" }] });
    expect(WIDGET_KEYS).not.toContain("origins");
    expect(WIDGET_KEYS).not.toContain("desk");
  });
});

describe("canonicalJson", () => {
  test("is the same whatever the key order, and skips absent values", () => {
    expect(canonicalJson({ b: 1, a: [{ y: "ي", x: undefined, z: null }] })).toBe(
      canonicalJson({ a: [{ z: null, y: "ي" }], b: 1 }),
    );
  });
});
