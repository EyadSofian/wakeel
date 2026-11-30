import { describe, expect, test } from "vitest";
import { effortFor, fastModelAllowed } from "../../src/reasoning";

/** ADR-065: `reasoning: "auto"` thinks only where a reply needs judgement. */
describe("effortFor", () => {
  const quiet = { afterData: false, inboundCount: 1, latest: "السلام عليكم" };

  test.each([
    // A fixed setting is sent as written, and unset stays unset (the provider's default).
    [undefined, quiet, undefined],
    ["none", { ...quiet, afterData: true }, "none"],
    ["medium", quiet, "medium"],
    // auto: greetings and short discovery answers early in the conversation are answered at once.
    ["auto", quiet, "none"],
    ["auto", { ...quiet, inboundCount: 2, latest: "أحمد" }, "none"],
    ["auto", { ...quiet, inboundCount: 2, latest: "ميكانيكا" }, "none"],
    // auto: composing from search or tool results is where judgement is needed.
    ["auto", { ...quiet, afterData: true }, "low"],
    // auto: a short answer later in the conversation fetches without thinking; the step that answers
    // from what it fetched thinks and checks the fit (ADR-072, which drops ADR-065's third-message rule).
    ["auto", { ...quiet, inboundCount: 3, latest: "ميكانيكا" }, "none"],
    ["auto", { ...quiet, inboundCount: 6, latest: "تفاصيل عن سي اف ام" }, "none"],
    ["auto", { ...quiet, inboundCount: 6, latest: "ميكانيكا", afterData: true }, "low"],
    // auto: a comparison or a request for advice, in Arabic, dialect or English, at any point.
    ["auto", { ...quiet, latest: "قارن لي بين Revit و AutoCAD" }, "low"],
    ["auto", { ...quiet, latest: "إيه الأنسب ليا؟" }, "low"],
    ["auto", { ...quiet, latest: "انصحني أبدأ بإيه" }, "low"],
    ["auto", { ...quiet, latest: "وش الأفضل لي" }, "low"],
    ["auto", { ...quiet, latest: "which course should I take first?" }, "low"],
    // auto: a long message carries several facts to weigh.
    ["auto", { ...quiet, latest: "اياد بدور على شهادات احترافيه انا خمس سنين خبره في الصيانة والتشغيل" }, "low"],
  ] as const)("%s %j → %s", (setting, signals, effort) => {
    expect(effortFor(setting, signals)).toBe(effort);
  });
});

/** ADR-072 keeps ADR-068's scope: the fast model only answers the first two customer messages. */
describe("fastModelAllowed", () => {
  test.each([
    [1, true],
    [2, true],
    [3, false],
    [7, false],
  ])("customer message %i → %s", (inboundCount, allowed) => {
    expect(fastModelAllowed({ afterData: false, inboundCount, latest: "ميكانيكا" })).toBe(allowed);
  });
});
