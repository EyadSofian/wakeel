import { describe, expect, test } from "vitest";
import { usageDays } from "./UsageScreen";

const zero = { conversations: 0, llmTokens: 0, embeddingTokens: 0, codeMs: 0, webhookDeliveries: 0 };

describe("usageDays", () => {
  test("charts live conversations only; test traffic never joins the line", () => {
    const days = usageDays(
      {
        from: "2026-12-12",
        until: "2026-12-13",
        days: [
          { day: "2026-12-12", live: { ...zero, conversations: 4 }, test: { ...zero, conversations: 9 } },
          { day: "2026-12-13", live: { ...zero, conversations: 1 }, test: zero },
        ],
        agents: [],
      },
      "en",
    );
    expect(days.map((d) => [d.label, d.value])).toEqual([
      ["Dec 12", 4],
      ["Dec 13", 1],
    ]);
  });

  test("labels days in the reader's locale without moving them across midnight", () => {
    const [day] = usageDays(
      { from: "2026-12-13", until: "2026-12-13", days: [{ day: "2026-12-13", live: zero, test: zero }], agents: [] },
      "ar",
    );
    expect(day?.title).toContain("13 ديسمبر");
  });

  test("a range longer than two weeks is charted by week, the last week ending today", () => {
    const days = Array.from({ length: 30 }, (_, i) => ({
      day: new Date(Date.UTC(2026, 10, 14 + i)).toISOString().slice(0, 10),
      live: { ...zero, conversations: 1 },
      test: { ...zero, conversations: 5 },
    }));
    const weeks = usageDays({ from: days[0]?.day ?? "", until: days.at(-1)?.day ?? "", days, agents: [] }, "en");
    expect(weeks.map((w) => w.value)).toEqual([2, 7, 7, 7, 7]);
    expect(weeks.at(-1)?.label).toBe("Dec 7");
  });

  test("nothing loaded yet is an empty chart", () => {
    expect(usageDays(undefined, "en")).toEqual([]);
  });
});
