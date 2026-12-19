import { describe, expect, test } from "vitest";
import {
  archiveIssue,
  DEFAULT_LOST_REASONS,
  DEFAULT_PIPELINE,
  formatMinor,
  isCurrency,
  lineTotal,
  moneyIssue,
  parseMajor,
  planEdit,
  validatePipelineName,
  validateStages,
} from "../src/index";

describe("money", () => {
  test.each([
    [{ amountMinor: 100, currency: "USD" }, null],
    [{ amountMinor: -1, currency: "USD" }, "value_negative"],
    [{ amountMinor: 1.5, currency: "USD" }, "value_negative"],
    [{ amountMinor: 10_000_000_000_01, currency: "USD" }, "value_too_large"],
    [{ amountMinor: 10, currency: "XYZ" }, "currency_invalid"],
    [{ amountMinor: 10, currency: "kwd" }, null],
    [null, null],
    [undefined, null],
  ] as const)("%j → %s", (value, issue) => {
    expect(moneyIssue(value)).toBe(issue);
  });

  test("currency names", () => {
    expect(isCurrency("KWD")).toBe(true);
    expect(isCurrency("JPY")).toBe(false);
  });

  test.each([
    [1, 10_000, 0, 10_000],
    [2.5, 1_000, 10, 2_250],
    [3, 3_333, 0, 9_999],
    [0.33, 100, 0, 33],
    [1, 1_001, 50, 501],
    [1.5, 3, 0, 5],
    [100_000, 1_000_000_000_00, 100, 0],
  ])("line total of %f × %i at %f%% off is %i, rounded half away from zero", (q, unit, off, total) => {
    expect(lineTotal(q, unit, off)).toBe(total);
  });

  test("minor units are written and read with the currency's own digits", () => {
    expect(formatMinor(125050, "USD")).toBe("1250.50");
    expect(formatMinor(1250500, "KWD")).toBe("1250.500");
    expect(formatMinor(5, "USD")).toBe("0.05");
    expect(formatMinor(-5, "USD")).toBe("-0.05");
    expect(parseMajor("1,250.5", "USD")).toBe(125050);
    expect(parseMajor("1250.500", "KWD")).toBe(1250500);
    expect(parseMajor("12", "EGP")).toBe(1200);
    expect(parseMajor("12.345", "USD")).toBeNull();
    expect(parseMajor("abc", "USD")).toBeNull();
    expect(parseMajor("", "USD")).toBeNull();
  });
});

const stage = (name: string, extra: object = {}) => ({ name, requirements: [], ...extra });

describe("pipeline validation", () => {
  test("names", () => {
    expect(validatePipelineName("Sales")).toBeNull();
    expect(validatePipelineName("  ")).toBe("pipeline_name_invalid");
    expect(validatePipelineName("x".repeat(101))).toBe("pipeline_name_invalid");
  });

  test.each([
    [[], "pipeline_stages_invalid"],
    [Array.from({ length: 21 }, (_, i) => stage(`S${i}`)), "pipeline_stages_invalid"],
    [[stage(" ")], "pipeline_stage_name_invalid"],
    [[stage("x".repeat(61))], "pipeline_stage_name_invalid"],
    [[stage("A", { probability: 101 })], "pipeline_probability_invalid"],
    [[stage("A", { requirements: ["colour"] })], "pipeline_requirement_unknown"],
    [[stage("A"), stage("a")], "pipeline_stage_duplicate"],
    [[stage("Won")], "pipeline_stage_duplicate"],
    [[stage("lost")], "pipeline_stage_duplicate"],
    [[stage("A", { requirements: ["value", "expected_close", "next_step", "field:qualified_ok"] })], null],
    [[stage("جديد"), stage("مؤهل")], null],
  ])("%j → %s", (stages, issue) => {
    expect(validateStages(stages as never)).toBe(issue);
  });

  test("the default pipeline and lost reasons pass their own rules", () => {
    expect(
      validateStages(
        DEFAULT_PIPELINE.stages.map((s) => ({
          name: s.name,
          probability: s.probability,
          requirements: [...s.requirements],
        })),
      ),
    ).toBeNull();
    expect(DEFAULT_LOST_REASONS.map((r) => r.code)).toEqual([
      "no_response",
      "price",
      "competitor",
      "not_qualified",
      "timing",
      "not_suitable",
      "other",
    ]);
  });
});

describe("planEdit", () => {
  const active = [
    { id: "a", name: "New" },
    { id: "b", name: "Qualified" },
    { id: "c", name: "Proposal" },
  ];
  const base = { archived: false, name: "Sales", active, retire: [], stagesWithOpenDeals: new Set<string>() };
  const input = (id: string | undefined, name: string) => ({
    ...(id ? { id } : {}),
    name,
    requirements: [] as string[],
  });

  test("reorders, renames, adds and archives with one removed stage that has no deals", () => {
    const r = planEdit({ ...base, edits: [input("c", "Proposal"), input("a", "Fresh"), input(undefined, "Demo")] });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.plan.update.map((u) => [u.id, u.position])).toEqual([
      ["c", 0],
      ["a", 1],
    ]);
    expect(r.plan.add.map((a) => [a.input.name, a.position])).toEqual([["Demo", 2]]);
    expect(r.plan.archive).toEqual(["b"]);
    expect(r.plan.openCount).toBe(3);
  });

  test("a removed stage with open deals must say where they go", () => {
    const edits = [input("a", "New"), input("c", "Proposal")];
    const blocked = planEdit({ ...base, edits, stagesWithOpenDeals: new Set(["b"]) });
    expect(blocked).toEqual({ ok: false, code: "pipeline_stage_has_deals", stages: ["Qualified"] });
    const moved = planEdit({
      ...base,
      edits,
      stagesWithOpenDeals: new Set(["b"]),
      retire: [{ stageId: "b", moveOpenDealsTo: "c" }],
    });
    expect(moved.ok && moved.plan.remap).toEqual([{ fromStageId: "b", toStageId: "c" }]);
  });

  test.each([
    [{ archived: true, edits: [input("a", "New")] }, "pipeline_archived"],
    [{ name: " ", edits: [input("a", "New")] }, "pipeline_name_invalid"],
    [{ edits: [] }, "pipeline_stages_invalid"],
    [{ edits: [input("a", "New"), input("a", "Again")] }, "pipeline_stage_repeated"],
    [{ edits: [input("zzz", "Ghost")] }, "pipeline_stage_unknown"],
    [
      {
        edits: [input("a", "New")],
        retire: [
          { stageId: "b", moveOpenDealsTo: "a" },
          { stageId: "b", moveOpenDealsTo: "a" },
        ],
      },
      "pipeline_retire_repeated",
    ],
    [
      { edits: [input("a", "New"), input("b", "Q")], retire: [{ stageId: "b", moveOpenDealsTo: "a" }] },
      "pipeline_retire_not_removed",
    ],
    [
      { edits: [input("a", "New")], retire: [{ stageId: "b", moveOpenDealsTo: "c" }] },
      "pipeline_retire_target_invalid",
    ],
  ] as const)("%j → %s", (over, code) => {
    const r = planEdit(Object.assign({}, base, { edits: [] }, over) as never);
    expect(r).toMatchObject({ ok: false, code });
  });

  test("archiving needs a non-default pipeline with no open deals", () => {
    expect(archiveIssue({ archived: true, isDefault: true, openDeals: 5 })).toBeNull();
    expect(archiveIssue({ archived: false, isDefault: true, openDeals: 0 })).toBe("pipeline_default_cannot_archive");
    expect(archiveIssue({ archived: false, isDefault: false, openDeals: 2 })).toBe("pipeline_has_open_deals");
    expect(archiveIssue({ archived: false, isDefault: false, openDeals: 0 })).toBeNull();
  });
});
