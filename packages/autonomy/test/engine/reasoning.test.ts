import { describe, expect, test } from "vitest";
import { effortFor, fastModelAllowed, isSmallTalk } from "../../src/reasoning";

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

/** ADR-072 keeps ADR-068's scope to the first two customer messages; ADR-073 to small talk. */
describe("fastModelAllowed", () => {
  test.each([
    [1, "السلام عليكم", true],
    [2, "شكرا", true],
    [3, "شكرا", false],
    [7, "السلام عليكم", false],
    [1, "ميكانيكا", false],
  ])("customer message %i, %s → %s", (inboundCount, latest, allowed) => {
    expect(fastModelAllowed({ afterData: false, inboundCount, latest })).toBe(allowed);
  });
});

/**
 * ADR-073. The first four "asks for something" rows are production messages the fast model answered
 * without looking anything up on 2026-12-01: it invented a track's courses, ignored an unknown course,
 * and promised prices it never showed.
 */
describe("isSmallTalk", () => {
  test.each([
    "ايه الكورسات اللي في مسار الكهرباء؟",
    "عندكم كورس جراحة القلب المفتوح؟",
    "السلام عليكم، أنا من مصر. بكام كورس البريمافيرا؟",
    "إيه الكورسات اللي في مسار BIM؟",
    // A yes to "shall I show the prices?" needs the lookup.
    "تمام",
    "ماشي",
    "ok",
    "اوك ورني",
    // Discovery answers lead to a recommendation.
    "ميكانيكا",
    "أنا من مصر",
    "مهندس مدني خبرة ٥ سنين",
    "Revit",
    "hi, how much is PMP?",
    "",
    "   ",
    "اسمي أحمد وعايز كورس ريفيت",
  ])("asks for something: %s", (message) => {
    expect(isSmallTalk(message)).toBe(false);
  });

  test.each([
    "السلام عليكم",
    "السلام عليكم ورحمة الله وبركاته",
    "السلام عليكم 🌹",
    "أهلاً",
    "اهلا وسهلا!",
    "مرحبا",
    "هلا والله",
    "صباح الخير",
    "ازيك عامل ايه",
    "كيفك",
    "شكراً جزيلاً",
    "شكرا شكرا",
    "متشكر جدا يا ماجد",
    "تسلم",
    "يعطيك العافية",
    "جزاك الله خير",
    "مع السلامة",
    "Hi",
    "hello!",
    "Thanks",
    "thank you",
    "good morning",
    "اسمي أحمد",
    "انا اسمي محمد علي",
    "My name is Sara",
  ])("small talk: %s", (message) => {
    expect(isSmallTalk(message)).toBe(true);
  });
});
