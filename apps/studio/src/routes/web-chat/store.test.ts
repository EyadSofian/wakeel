import { SCREENSHOT_FIXTURES } from "@wakeel/testing/fixtures/rtl";
import { describe, expect, test } from "vitest";
import { blankPopup, cleanWidget, popupTargets, previewSettings, snippetFor } from "./model";
import { createWidgetStore } from "./store";

const saved = {
  title: "ماجد",
  language: "ar" as const,
  popups: [
    { text: "أول", showOn: ["/courses/"] },
    { text: "ثاني", guestOnly: true },
    { text: "ثالث", priority: true },
  ],
};

describe("web chat store", () => {
  test("starts clean and becomes dirty with an edit; reset goes back to what was saved", () => {
    const store = createWidgetStore(saved);
    expect(store.getState().dirty).toBe(false);
    store.getState().setField("subtitle", "مساعد إنجوسوفت");
    expect(store.getState().dirty).toBe(true);
    store.getState().setField("subtitle", "");
    expect(store.getState().dirty).toBe(false);
    store.getState().setField("title", "Majed");
    store.getState().reset(saved);
    expect(store.getState().draft.title).toBe("ماجد");
    expect(store.getState().dirty).toBe(false);
  });

  test("adds a popup at the end and selects it", () => {
    const store = createWidgetStore(saved);
    store.getState().addPopup();
    const s = store.getState();
    expect(s.draft.popups).toHaveLength(4);
    expect(s.selected).toBe(3);
    expect(s.draft.popups?.[3]).toEqual(blankPopup());
  });

  test("moves a popup up and down, keeping the selection on it, and stops at the ends", () => {
    const store = createWidgetStore(saved);
    store.getState().select(2);
    store.getState().movePopup(2, -1);
    expect(store.getState().draft.popups?.map((p) => p.text)).toEqual(["أول", "ثالث", "ثاني"]);
    expect(store.getState().selected).toBe(1);
    store.getState().movePopup(0, -1);
    store.getState().movePopup(2, 1);
    expect(store.getState().draft.popups?.map((p) => p.text)).toEqual(["أول", "ثالث", "ثاني"]);
  });

  test("duplicates a popup right after it", () => {
    const store = createWidgetStore(saved);
    store.getState().duplicatePopup(0);
    expect(store.getState().draft.popups?.map((p) => p.text)).toEqual(["أول", "أول", "ثاني", "ثالث"]);
    expect(store.getState().selected).toBe(1);
  });

  test("removes a popup and brings it back in place with undo", () => {
    const store = createWidgetStore(saved);
    store.getState().select(1);
    store.getState().removePopup(1);
    expect(store.getState().draft.popups?.map((p) => p.text)).toEqual(["أول", "ثالث"]);
    expect(store.getState().selected).toBeUndefined();
    expect(store.getState().removed).toMatchObject({ index: 1, popup: { text: "ثاني" } });
    store.getState().undoRemove();
    expect(store.getState().draft.popups?.map((p) => p.text)).toEqual(["أول", "ثاني", "ثالث"]);
    expect(store.getState().removed).toBeUndefined();
    expect(store.getState().dirty).toBe(false);
  });

  test("updates one popup's fields and clears empty ones", () => {
    const store = createWidgetStore(saved);
    store.getState().updatePopup(0, { ask: "عايز أعرف المواعيد", showOn: [] });
    expect(store.getState().draft.popups?.[0]).toEqual({ text: "أول", ask: "عايز أعرف المواعيد", showOn: [] });
    expect(cleanWidget(store.getState().draft).popups?.[0]).toEqual({ text: "أول", ask: "عايز أعرف المواعيد" });
  });

  test("adds drafted popups after the current ones, or replaces them all", () => {
    const store = createWidgetStore(saved);
    store.getState().addPopups([{ text: "جديد" }]);
    expect(store.getState().draft.popups?.map((p) => p.text)).toEqual(["أول", "ثاني", "ثالث", "جديد"]);
    store.getState().replacePopups([{ text: "وحيد" }]);
    expect(store.getState().draft.popups?.map((p) => p.text)).toEqual(["وحيد"]);
    expect(store.getState().selected).toBeUndefined();
  });

  test("never holds more than 30 popups or 4 starters", () => {
    const store = createWidgetStore({ popups: Array.from({ length: 29 }, (_, i) => ({ text: `${i}` })) });
    store.getState().addPopups([{ text: "a" }, { text: "b" }, { text: "c" }]);
    expect(store.getState().draft.popups).toHaveLength(30);
    expect(store.getState().canAddPopup).toBe(false);
    store.getState().setField("starters", ["1", "2", "3", "4", "5"]);
    expect(store.getState().draft.starters).toHaveLength(4);
  });
});

describe("model", () => {
  test("cleanWidget drops empty strings, empty lists and empty English versions, and keeps Arabic text exactly", () => {
    const text = SCREENSHOT_FIXTURES[1]?.text ?? "";
    expect(
      cleanWidget({
        title: " ماجد ",
        subtitle: "",
        starters: ["", " سؤال "],
        popups: [{ text, ask: "", showOn: [" /courses/ ", ""], en: { text: "" }, activeFrom: "" }],
      }),
    ).toEqual({ title: "ماجد", starters: ["سؤال"], popups: [{ text, showOn: ["/courses/"] }] });
  });

  test("previewSettings fills the widget's defaults from the shared reader", () => {
    expect(previewSettings({ language: "en" })).toMatchObject({ title: "Chat", lang: "en", position: "right" });
    expect(previewSettings({ popups: [{ text: "" }, { text: "ok" }] }).popups).toEqual([{ text: "ok" }]);
  });

  test("popupTargets says where and for whom a popup shows", () => {
    expect(popupTargets({ text: "x" })).toEqual({ where: "everywhere", who: "everyone", scheduled: false });
    expect(popupTargets({ text: "x", showOn: ["/a", "/b"], loggedInOnly: true, activeUntil: "2026-12-31" })).toEqual({
      where: "pages",
      who: "signedIn",
      scheduled: true,
    });
    expect(popupTargets({ text: "x", showOnHome: true, guestOnly: true })).toMatchObject({
      where: "rules",
      who: "guests",
    });
  });

  test("the embed snippet loads the script asynchronously and nothing else", () => {
    expect(snippetFor("https://api.wakeelk.org/chat/v1/chn_1.js")).toBe(
      '<script src="https://api.wakeelk.org/chat/v1/chn_1.js" async></script>',
    );
  });
});
