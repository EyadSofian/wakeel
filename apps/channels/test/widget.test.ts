import { describe, expect, test } from "vitest";
import { widgetScript, widgetSettings } from "../src/widget";

/** ADR-123 §2: the widget script is built from settings only, and nothing in them can break out. */

describe("the widget script", () => {
  test("settings are read with safe defaults and limits", () => {
    expect(widgetSettings({})).toEqual({
      title: "Chat",
      subtitle: "",
      greeting: "",
      color: "#0e7c7b",
      lang: "ar",
      avatarUrl: "",
      starters: [],
      cardLinkLabel: "",
    });
    const s = widgetSettings({
      title: "ماجد",
      color: "red",
      avatarUrl: "http://insecure.example/a.png",
      starters: ["أ", "ب", "ج", "د", "هـ", 5, "  "],
      language: "en",
    });
    expect(s).toMatchObject({ title: "ماجد", color: "#0e7c7b", avatarUrl: "", lang: "en" });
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
