import { describe, expect, test, vi } from "vitest";
import { clientKey, Drafts, drafts as shared } from "./drafts";
import { sessionChanged } from "./session-change";

describe("Drafts", () => {
  test("a draft belongs to its thread, so one customer's text is never offered to another", () => {
    const drafts = new Drafts();
    drafts.set("thr_a", "reply", "مرحبا");
    drafts.set("thr_b", "reply", "Hello");
    expect(drafts.get("thr_a", "reply")).toBe("مرحبا");
    expect(drafts.get("thr_b", "reply")).toBe("Hello");
    drafts.set("thr_a", "reply", "");
    expect(drafts.get("thr_a", "reply")).toBe("");
  });

  test("a private note is never the reply's text", () => {
    const drafts = new Drafts();
    drafts.set("thr_a", "note", "internal only");
    expect(drafts.get("thr_a", "reply")).toBe("");
    drafts.set("thr_a", "reply", "Hi");
    expect(drafts.get("thr_a", "note")).toBe("internal only");
  });

  test("the same text keeps its key until it is accepted", () => {
    const drafts = new Drafts();
    const key = drafts.keyFor("thr_a", "Hi");
    expect(drafts.keyFor("thr_a", "Hi")).toBe(key);
    expect(drafts.keyFor("thr_a", "Hi again")).not.toBe(key);
    const last = drafts.keyFor("thr_a", "Hi");
    drafts.accepted("thr_a", "reply", "Hi");
    expect(drafts.keyFor("thr_a", "Hi")).not.toBe(last);
  });

  test("the same text with another file is another message", () => {
    const drafts = new Drafts();
    const key = drafts.keyFor("thr_a", "Hi", ["iatt_1"]);
    expect(drafts.keyFor("thr_a", "Hi", ["iatt_1"])).toBe(key);
    expect(drafts.keyFor("thr_a", "Hi", ["iatt_2"])).not.toBe(key);
  });

  test("an accepted message clears its draft, not what was typed while it was on its way", () => {
    const drafts = new Drafts();
    drafts.set("thr_a", "reply", " Hi ");
    drafts.accepted("thr_a", "reply", "Hi");
    expect(drafts.get("thr_a", "reply")).toBe("");
    drafts.set("thr_a", "reply", "Hi, and one more thing");
    drafts.accepted("thr_a", "reply", "Hi");
    expect(drafts.get("thr_a", "reply")).toBe("Hi, and one more thing");
  });

  test("clear forgets everything and tells the open composer", () => {
    const drafts = new Drafts();
    drafts.set("thr_a", "note", "x");
    const heard = vi.fn();
    drafts.subscribe(heard);
    drafts.clear();
    expect(drafts.get("thr_a", "note")).toBe("");
    expect(heard).toHaveBeenCalledOnce();
  });
});

test("signing in or out forgets the drafts of whoever used this tab before", () => {
  shared.set("thr_a", "note", "about the last customer");
  sessionChanged();
  expect(shared.get("thr_a", "note")).toBe("");
});

describe("clientKey", () => {
  test("is long enough for the api and different each time", () => {
    const a = clientKey();
    expect(a.length).toBeGreaterThanOrEqual(8);
    expect(clientKey()).not.toBe(a);
  });
});
