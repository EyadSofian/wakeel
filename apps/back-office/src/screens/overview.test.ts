import { describe, expect, test } from "vitest";
import { signupDays } from "./Overview";

describe("the overview's sign-ups chart", () => {
  const activity = {
    days: [
      "2026-12-04",
      "2026-12-05",
      "2026-12-06",
      "2026-12-07",
      "2026-12-08",
      "2026-12-09",
      "2026-12-10",
      "2026-12-11",
    ],
    signups: [9, 1, 2, 3, 4, 5, 6, 7],
    workspaces: [0, 0, 0, 0, 0, 0, 0, 0],
    plans: [],
  };

  test("keeps the last seven days, in order, labelled without a time-zone shift", () => {
    const days = signupDays(activity, "en");
    expect(days.map((d) => d.value)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(days[0]?.label).toBe("Sat");
    expect(days.at(-1)?.title).toBe("Friday, December 11");
  });

  test("labels Arabic days in Arabic, and draws nothing without data", () => {
    expect(signupDays(activity, "ar", 1)[0]?.label).toBe("الجمعة");
    expect(signupDays(undefined, "en")).toEqual([]);
  });
});
