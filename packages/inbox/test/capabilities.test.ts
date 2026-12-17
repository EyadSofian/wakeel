import { describe, expect, test } from "vitest";
import { CAPABILITIES, closesWithin, windowFor } from "../src/index";

const at = (iso: string) => new Date(iso);

describe("windowFor", () => {
  const last = at("2026-12-17T10:00:00Z");

  test.each([
    ["whatsapp", "2026-12-17T20:00:00Z", "open"],
    ["whatsapp", "2026-12-18T10:00:00Z", "closed"],
    ["messenger", "2026-12-18T11:00:00Z", "tag"],
    ["instagram", "2026-12-25T10:00:01Z", "closed"],
    ["web_chat", "2027-02-01T00:00:00Z", "none"],
    ["telegram", "2027-02-01T00:00:00Z", "none"],
    ["custom", "2027-02-01T00:00:00Z", "none"],
  ] as const)("%s at %s → %s", (kind, now, state) => {
    expect(windowFor(kind, last, at(now)).state).toBe(state);
  });

  test("a channel with a window and no customer message yet is closed", () => {
    expect(windowFor("whatsapp", null, last)).toEqual({ state: "closed", closesAt: null });
  });

  test("the open window reports when it closes", () => {
    expect(windowFor("whatsapp", last, at("2026-12-17T11:00:00Z")).closesAt).toEqual(at("2026-12-18T10:00:00Z"));
  });

  test("closesWithin finds a window that ends soon, not one that ended or never ends", () => {
    expect(closesWithin("whatsapp", last, at("2026-12-18T08:30:00Z"), 2)).toBe(true);
    expect(closesWithin("whatsapp", last, at("2026-12-17T11:00:00Z"), 2)).toBe(false);
    expect(closesWithin("whatsapp", last, at("2026-12-19T11:00:00Z"), 2)).toBe(false);
    expect(closesWithin("web_chat", last, at("2026-12-17T11:00:00Z"), 2)).toBe(false);
  });

  test("every channel kind has capabilities", () => {
    expect(Object.keys(CAPABILITIES).sort()).toEqual(
      ["custom", "email", "instagram", "messenger", "simulator", "telegram", "web_chat", "whatsapp"].sort(),
    );
  });
});
