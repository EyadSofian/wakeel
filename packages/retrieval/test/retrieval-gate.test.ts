import { describe, expect, test } from "vitest";
import { legacyInput, lexicalProxy, type ProxyOptions, productionInput } from "../evals/lexical-proxy";

/**
 * ADR-087 §8, the offline retrieval gate. The proxy is deterministic, so the floors are the measured
 * values rounded down: any change to chunking, the indexed text, the normaliser or expansion that
 * loses a question in any slice or dialect fails `pnpm check`. Raise a floor when a change gains;
 * lowering one needs a line in the PR saying why, and the model-backed report.
 */

const PRODUCTION: ProxyOptions = { input: productionInput, followUp: "as-asked", expand: true };
/** Follow-ups searched as the agent's standalone query would name the course (ADR-087 §3). */
const STANDALONE: ProxyOptions = { input: productionInput, followUp: "with-history", expand: true };

const FLOORS = {
  production: {
    overall: 0.51,
    slices: { single: 0.66, "follow-up": 0.2, table: 0.72, "near-miss": 0.53 },
    locales: { msa: 0.63, egyptian: 0.52, gulf: 0.56, "code-switched": 0.34 },
  },
  standalone: {
    overall: 0.67,
    slices: { single: 0.66, "follow-up": 0.72, table: 0.72, "near-miss": 0.53 },
    locales: { msa: 0.84, egyptian: 0.63, gulf: 0.75, "code-switched": 0.43 },
  },
} as const;

describe.each([
  ["production", PRODUCTION],
  ["standalone", STANDALONE],
] as const)("the %s configuration on the realistic set", (name, options) => {
  const report = lexicalProxy(options);
  const floor = FLOORS[name];

  test("holds its overall recall@5", () => {
    expect(report.overall.recallAt5).toBeGreaterThanOrEqual(floor.overall);
  });

  test.each(report.slices.map((s) => [s.slice, s.recallAt5] as const))("slice %s holds its floor", (slice, recall) => {
    expect(recall).toBeGreaterThanOrEqual(floor.slices[slice]);
  });

  test.each(report.locales.map((l) => [l.locale, l.recallAt5] as const))(
    "locale %s holds its floor",
    (locale, recall) => {
      expect(recall).toBeGreaterThanOrEqual(floor.locales[locale]);
    },
  );
});

test("ADR-087 §1 beats the index it replaced in every slice and dialect", () => {
  const before = lexicalProxy({ input: legacyInput, followUp: "as-asked", expand: false });
  const after = lexicalProxy(PRODUCTION);
  expect(after.overall.recallAt5).toBeGreaterThan(before.overall.recallAt5);
  for (const [i, s] of after.slices.entries())
    expect(s.recallAt5, s.slice).toBeGreaterThanOrEqual(before.slices[i]?.recallAt5 ?? 1);
  for (const [i, l] of after.locales.entries())
    expect(l.recallAt5, l.locale).toBeGreaterThanOrEqual(before.locales[i]?.recallAt5 ?? 1);
});
