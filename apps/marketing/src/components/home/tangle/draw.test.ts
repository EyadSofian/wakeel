import { describe, expect, it } from "vitest";
import { crossings, KNOT_COUNT, knotPoints, weave } from "./draw";

describe("the rope", () => {
  it.each(Array.from({ length: KNOT_COUNT }, (_, i) => i))("knot %i is tied: it alternates over and under", (i) => {
    const points = knotPoints(i, [0, 0], 100);
    const pairs = crossings(points);
    expect(pairs.length).toBeGreaterThanOrEqual(7);
    const over = weave(pairs);
    // Along the rope, every other crossing is the upper one.
    const visits = pairs
      .flatMap(([a, b], id) => [
        { at: a, up: over[id] === a },
        { at: b, up: over[id] === b },
      ])
      .sort((x, y) => x.at - y.at);
    visits.forEach((v, n) => {
      expect(v.up, `visit ${n}`).toBe(n % 2 === 0);
    });
  });

  it("goes in on one side and out on the other", () => {
    const points = knotPoints(0, [50, 20], 10);
    expect(points[0]?.[0]).toBeLessThan(50 - 10);
    expect(points.at(-1)?.[0]).toBeGreaterThan(50 + 10);
    expect(points[0]?.[1]).toBeCloseTo(20);
    expect(points.at(-1)?.[1]).toBeCloseTo(20);
  });
});
