import type { AuditEntryResponse } from "@wakeel/contracts/browser";
import { FALLBACK_PUBLIC_PLANS } from "@wakeel/contracts/browser";
import { describe, expect, test } from "vitest";
import { formatPlurals, interpolate, type LocaleContextValue, type MessageKey } from "../i18n";
import { ar } from "../i18n/messages/ar";
import { en } from "../i18n/messages/en";
import {
  changeLabel,
  confirmsName,
  describeActivity,
  firstName,
  planSummary,
  purgeLabel,
  sparkPaths,
  standingNotice,
  weekStat,
  workspaceDays,
  workspaceTotals,
} from "./home-model";

/** The provider's `t`, without React: the catalogue, its plural blocks and its placeholders. */
const translator =
  (catalogue: Readonly<Record<MessageKey, string>>, locale: string): LocaleContextValue["t"] =>
  (key, params) =>
    interpolate(formatPlurals(catalogue[key], params, locale), params);
const t = translator(en, "en");
const tAr = translator(ar, "ar");

describe("weekStat", () => {
  test("totals this week and compares with the week before", () => {
    const values = [1, 1, 1, 1, 1, 1, 4, 2, 2, 2, 2, 0, 0, 0];
    const s = weekStat(values);
    expect(s.total).toBe(8);
    expect(s.change).toBe(-20);
    expect(s.series).toEqual([2, 2, 2, 2, 0, 0, 0]);
    expect(changeLabel(s, t, "en")).toBe("-20% from last week");
  });

  test("nothing to compare: new this week, or no traffic yet", () => {
    expect(changeLabel(weekStat([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 3, 0]), t, "en")).toBe("New this week");
    expect(changeLabel(weekStat(undefined), t, "en")).toBe("No live traffic yet");
    expect(weekStat(undefined).series).toHaveLength(7);
  });

  test("a rise is signed", () => {
    expect(changeLabel(weekStat([0, 0, 0, 0, 0, 0, 2, 0, 0, 0, 0, 0, 0, 3]), t, "en")).toBe("+50% from last week");
  });

  test("Arabic: the percent in the locale's format", () => {
    const label = changeLabel(weekStat([0, 0, 0, 0, 0, 0, 2, 0, 0, 0, 0, 0, 0, 3]), tAr, "ar");
    // Intl wraps the sign and the percent in direction marks, so the number keeps its order in RTL.
    expect(label).toBe(
      `${new Intl.NumberFormat("ar", { style: "percent", signDisplay: "exceptZero" }).format(0.5)} عن الأسبوع الماضي`,
    );
    expect(label).toContain("50");
    expect(changeLabel(weekStat(undefined), tAr, "ar")).toBe("لا حركة مباشرة بعد");
  });
});

test("sparkPaths stays inside its box and closes the area", () => {
  const { line, area } = sparkPaths([0, 5, 2, 9, 0]);
  expect(line.startsWith("M0.00,30.00")).toBe(true);
  expect(area.endsWith("L100,32 L0,32 Z")).toBe(true);
  for (const n of line.match(/-?\d+\.\d+/g) ?? []) {
    expect(Number(n)).toBeGreaterThanOrEqual(0);
    expect(Number(n)).toBeLessThanOrEqual(100);
  }
  expect(sparkPaths([])).toEqual({ line: "", area: "" });
});

test("describeActivity names the agent, in words", () => {
  const entry = (action: string, meta: Record<string, string | number> = {}): AuditEntryResponse => ({
    id: "aud_1",
    at: "2026-12-10T00:00:00.000Z",
    actor: { type: "user", id: "usr_1" },
    action,
    target: { type: "bot", id: "bot_1" },
    meta,
    ip: null,
  });
  const names = { agent: (id: string) => (id === "bot_1" ? "مساعد الكورسات" : undefined) };
  expect(describeActivity(entry("bot.published", { number: 3 }), names, t)).toBe(
    "published مساعد الكورسات (version 3)",
  );
  expect(describeActivity(entry("bot.created"), names, t)).toBe("created مساعد الكورسات");
  expect(describeActivity(entry("bot.rolled_back", { number: 2 }), names, t)).toBe(
    "rolled back مساعد الكورسات to version 2",
  );
  expect(describeActivity(entry("bot.restored", { number: 1 }), names, t)).toBe(
    "restored version 1 of مساعد الكورسات into its draft",
  );
  // ADR-099 §2: the key and the environment, never the value.
  expect(describeActivity(entry("config_var.set", { key: "CRM_TOKEN", env: "production" }), names, t)).toBe(
    "set CRM_TOKEN for live on مساعد الكورسات",
  );
  expect(describeActivity(entry("member.left"), names, t)).toBe("member left");
  // Arabic: the locale's words around the agent's own name, which is never translated.
  expect(describeActivity(entry("bot.published", { number: 3 }), names, tAr)).toBe("نشر مساعد الكورسات (الإصدار 3)");
  expect(describeActivity(entry("config_var.set", { key: "CRM_TOKEN", env: "production" }), names, tAr)).toBe(
    "عيّن CRM_TOKEN في البيئة المباشرة على مساعد الكورسات",
  );
});

describe("archive (ADR-090)", () => {
  const now = Date.parse("2026-12-12T10:00:00Z");
  const at = (days: number, hours = 0) => new Date(now + days * 86_400_000 + hours * 3_600_000).toISOString();

  test.each([
    [at(30), "Deleted in 30 days"],
    [at(1, 5), "Deleted in 1 day"],
    [at(0, 23), "Deleted within a day"],
    [at(-1), "Deleted within a day"],
  ])("purgeLabel(%s) is %s", (iso, label) => {
    expect(purgeLabel(iso, t, now)).toBe(label);
  });

  test.each([
    [at(2), "يُحذف بعد يومين"],
    [at(3), "يُحذف بعد 3 أيام"],
    [at(30), "يُحذف بعد 30 يومًا"],
    [at(0, 2), "يُحذف خلال يوم"],
  ])("Arabic purgeLabel(%s) is %s", (iso, label) => {
    expect(purgeLabel(iso, tAr, now)).toBe(label);
  });

  test.each([
    ["مساعد المبيعات", "مساعد المبيعات", true],
    ["  مساعد المبيعات ", "مساعد المبيعات", true],
    ["مساعد", "مساعد المبيعات", false],
    ["", "", false],
    ["Sales agent", "sales agent", false],
  ])("confirmsName(%j, %j) is %s", (typed, name, ok) => {
    expect(confirmsName(typed, name)).toBe(ok);
  });

  test("describes archive, restore and purge in the activity panel", () => {
    const entry = (action: string): AuditEntryResponse => ({
      id: "aud_1",
      at: at(0),
      action,
      actor: { type: "user", id: "usr_1" },
      target: { type: "bot", id: "bot_1" },
      meta: { name: "مساعد المبيعات" },
      ip: null,
    });
    const names = { agent: () => undefined };
    expect(describeActivity(entry("bot.archived"), names, t)).toBe("archived مساعد المبيعات");
    expect(describeActivity(entry("bot.unarchived"), names, t)).toBe("restored مساعد المبيعات");
    expect(describeActivity(entry("bot.purged"), names, t)).toBe("deleted مساعد المبيعات after 30 days in the archive");
  });
});

describe("ADR-092 home widgets", () => {
  const activity = {
    days: ["2026-12-05", "2026-12-06", "2026-12-07", "2026-12-08"],
    data: [
      { botId: "bot_a", messages: [1, 2, 3, 4], errors: [0, 1, 0, 0] },
      { botId: "bot_b", messages: [10, 0, 5, 1], errors: [0, 0, 2, 0] },
    ],
  };

  test("days add every agent up and keep the last n, labelled in the locale without a time-zone shift", () => {
    const days = workspaceDays(activity, "en", 3);
    expect(days.map((d) => [d.label, d.value, d.status])).toEqual([
      ["Sun", 2, 1],
      ["Mon", 8, 2],
      ["Tue", 5, 0],
    ]);
    expect(days[2]?.title).toBe("Tuesday, December 8");
    expect(workspaceDays(undefined, "en")).toEqual([]);
    expect(workspaceDays(activity, "ar-EG", 2)[0]?.label).toBe("الاثنين");
  });

  test("totals feed weekStat for the whole workspace", () => {
    expect(workspaceTotals(activity, "messages")).toEqual([11, 2, 8, 5]);
    expect(workspaceTotals(activity, "errors")).toEqual([0, 1, 2, 0]);
  });

  test("the plan card takes limits from the workspace and words from the plans on sale (ADR-098 §3)", () => {
    const used = { agents: 3, members: 2, storageBytes: 0, turnsPerMonth: 10 };
    const plans = FALLBACK_PUBLIC_PLANS;
    const limits = { agents: 25, workspaces: 5, members: 15, turnsPerMonth: 25_000, storageBytes: 1 };
    const business = planSummary(
      { planKey: "business", enforced: true, period: "2026-12", standing: null, limits, used },
      plans,
      t,
    );
    expect(business).toEqual({
      title: "Business plan",
      detail: "25 agents · 25,000 AI turns a month",
      chips: ["Advanced models", "Templates", "Evaluations"],
    });
    // The workspace's own version wins: an older version with fewer turns shows its own numbers.
    const older = { ...limits, agents: null, turnsPerMonth: 20_000 };
    expect(
      planSummary(
        { planKey: "business", enforced: true, period: "2026-12", standing: null, limits: older, used },
        plans,
        t,
      )?.detail,
    ).toBe("Unlimited agents · 20,000 AI turns a month");
    // A plan not on sale keeps its numbers but borrows no name or chips.
    expect(
      planSummary({ planKey: "enterprise", enforced: true, period: "2026-12", standing: null, limits, used }, plans, t),
    ).toEqual({
      title: "Enterprise plan",
      detail: "25 agents · 25,000 AI turns a month",
      chips: [],
    });
    expect(
      planSummary(
        { planKey: "pilot", enforced: false, period: "2026-12", standing: null, limits: null, used },
        plans,
        t,
      ),
    ).toEqual({
      title: "Pilot plan",
      detail: "A custom plan: no limits are enforced.",
      chips: [],
    });
    expect(planSummary(undefined, plans, t)).toBeNull();
    // Arabic: the plural forms Arabic needs, in its own digits.
    expect(
      planSummary({ planKey: "business", enforced: true, period: "2026-12", standing: null, limits, used }, plans, tAr)
        ?.detail,
    ).toBe("25 وكيلًا · 25,000 رد بالذكاء الاصطناعي شهريًا");
  });

  test("a subscription notice only when the agents have stopped or are about to (ADR-098 §4)", () => {
    const at = (phase: "active" | "expiring" | "grace" | "lapsed" | "suspended" | "cancelled") => ({
      phase,
      periodEnd: new Date("2026-12-01T00:00:00Z"),
      graceEndsAt: new Date("2026-12-15T00:00:00Z"),
    });
    expect(standingNotice(at("suspended"))).toEqual({ kind: "suspended", tone: "error" });
    expect(standingNotice(at("lapsed"))).toEqual({ kind: "lapsed", tone: "error" });
    expect(standingNotice(at("grace"))).toEqual({ kind: "grace", tone: "warning" });
    for (const quiet of ["active", "expiring", "cancelled"] as const) expect(standingNotice(at(quiet))).toBeNull();
    expect(standingNotice(null)).toBeNull();
    expect(standingNotice(undefined)).toBeNull();
  });

  test("first name for the greeting", () => {
    expect(firstName("Nour Hassan")).toBe("Nour");
    expect(firstName("  ")).toBe("");
    expect(firstName(undefined)).toBe("");
  });
});
