import { describe, expect, test } from "vitest";
import { effortFor } from "../../src/reasoning";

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
    // auto: from the third message the customer has given enough to recommend.
    ["auto", { ...quiet, inboundCount: 3, latest: "ميكانيكا" }, "low"],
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
