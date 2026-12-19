import { describe, expect, test } from "vitest";
import { WIDGET_RUNTIME, widgetPreviewPage, widgetScript, widgetSettings } from "../src/widget";

/** ADR-123 §2: the widget script is built from settings only, and nothing in them can break out. */

describe("the widget script", () => {
  test("settings are read with safe defaults and limits", () => {
    expect(widgetSettings({})).toEqual({
      title: "Chat",
      subtitle: "",
      greeting: "",
      color: "#2bcfce",
      accent: "#ec4d25",
      theme: "light",
      lang: "ar",
      avatarUrl: "",
      starters: [],
      cardLinkLabel: "",
      popups: [],
      popupDelayMs: 3500,
      popupRotateMs: 9000,
      courseNameSelector: "",
      position: "left",
    });
    const s = widgetSettings({
      title: "ماجد",
      color: "red",
      accentColor: "blue",
      avatarUrl: "http://insecure.example/a.png",
      starters: ["أ", "ب", "ج", "د", "هـ", 5, "  "],
      language: "en",
    });
    expect(s).toMatchObject({ title: "ماجد", color: "#2bcfce", accent: "#ec4d25", avatarUrl: "", lang: "en" });
    expect(widgetSettings({ theme: "dark" }).theme).toBe("dark");
    expect(widgetSettings({ theme: "neon" }).theme).toBe("light");
    expect(widgetSettings({ color: "#0e7c7b", accentColor: "#F5A623" })).toMatchObject({
      color: "#0e7c7b",
      accent: "#F5A623",
    });
    expect(s.starters).toEqual(["أ", "ب", "ج", "د"]);
  });

  test("a setting cannot close the script element or inject markup", () => {
    const js = widgetScript(
      "chn_x",
      widgetSettings({ title: "</script><img src=x onerror=alert(1)>", greeting: "<b>hi</b>" }),
    );
    expect(js).not.toContain("</script>");
    expect(js).not.toContain("<img");
    expect(js).not.toContain("innerHTML");
    expect(js).not.toContain("insertAdjacentHTML");
  });

  test("no emoji launcher, and pictures load without a referrer", () => {
    const js = widgetScript("chn_x", widgetSettings({ avatarUrl: "https://cdn.example.test/a.png" }));
    expect(js).not.toMatch(/\\u\{1F4AC\}|💬/u);
    expect(js).toContain("no-referrer");
    expect(js).toContain('dir = "auto"');
  });
});

describe("popups (ADR-123 §2)", () => {
  test("valid popups are kept, a bad one is dropped alone, and http links or long text are refused", () => {
    const s = widgetSettings({
      popups: [
        { text: "هل تحتاج مساعدة في شراء «{{course}}»؟", ask: "أحتاج مساعدة", askLabel: "ساعدني", showOn: ["/shop/"] },
        { text: "رابط غير آمن", link: "http://engosoft.example/x" },
        { text: "x".repeat(501) },
        {
          text: "🎁 دورة **مجانية**",
          link: "https://engosoft.example/free",
          code: "free100",
          guestOnly: true,
          en: { text: "Free" },
        },
        "not an object",
      ],
      popupDelayMs: -5,
      popupRotateMs: 10,
    });
    expect(s.popups.map((p) => p.text)).toEqual(["هل تحتاج مساعدة في شراء «{{course}}»؟", "🎁 دورة **مجانية**"]);
    expect(s.popupDelayMs).toBe(0);
    expect(s.popupRotateMs).toBe(3000);
  });

  test("popup text reaches the page as JSON data, never as markup", () => {
    const js = widgetScript("chn_x", widgetSettings({ popups: [{ text: "<img src=x onerror=alert(1)> **مرحبًا**" }] }));
    expect(js).not.toContain("<img");
    expect(js).toContain("\\u003cimg");
    expect(js).not.toContain("innerHTML");
  });
});

describe("the preview runtime (ADR-124 §3)", () => {
  test("the embedded script calls the same runtime with the channel's settings", () => {
    const js = widgetScript("chn_x", widgetSettings({ title: "ماجد" }));
    expect(js.startsWith(`(${WIDGET_RUNTIME})(`)).toBe(true);
    expect(js).toContain('"title":"ماجد"');
  });

  test("in preview the runtime makes no request, focuses nothing and reports the popups that show", () => {
    expect(WIDGET_RUNTIME).toContain('if (preview) throw new Error("preview")');
    expect(WIDGET_RUNTIME).toContain("if (preview) return;");
    expect(WIDGET_RUNTIME).toContain("if (!preview && !embedded) input.focus()");
    expect(WIDGET_RUNTIME).toContain("wakeelk-preview-visible");
    // Every request goes through `call`, which refuses in preview.
    expect(WIDGET_RUNTIME.match(/fetch\(/g)).toHaveLength(1);
  });

  test("the preview page holds no settings and never closes its script early", () => {
    const { html } = widgetPreviewPage();
    expect(html.match(/<\/script>/g)).toHaveLength(1);
    expect(html).not.toContain("chn_");
    expect(html).toContain('d.type !== "wakeelk-preview"');
    expect(html).toContain("e.source !== parent");
  });
});
