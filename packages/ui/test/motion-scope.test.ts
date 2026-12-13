import { m } from "motion/react";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, test } from "vitest";
import { MotionScope } from "../src/MotionScope";
import { motionFeatures } from "../src/motion-features";

/** ADR-102 §2: animation code loads with what animates. Biome refuses `motion` itself in app code. */
describe("MotionScope", () => {
  test("renders m elements at once, before the features arrive", () => {
    const html = renderToString(
      createElement(MotionScope, null, createElement(m.div, { id: "probe", initial: { opacity: 0 } })),
    );
    expect(html).toContain('id="probe"');
  });

  test("loads the full feature set, layout animation included", () => {
    expect(Object.keys(motionFeatures)).toEqual(expect.arrayContaining(["animation", "layout"]));
  });
});
