import { describe, expect, test } from "vitest";
import { duration, ease, exitDuration, MAX_BOUNCE, motionTokens, spring, stagger, stream } from "../src/motion";

describe("motion tokens match design system §2.6", () => {
  test("durations in seconds", () => {
    expect(duration).toEqual({ instant: 0.08, fast: 0.12, base: 0.16, slow: 0.2, slower: 0.24 });
  });

  test("springs", () => {
    expect(spring.snappy).toEqual({ type: "spring", visualDuration: 0.12, bounce: 0 });
    expect(spring.smooth).toEqual({ type: "spring", visualDuration: 0.18, bounce: 0.06 });
    expect(spring.gentle).toEqual({ type: "spring", visualDuration: 0.24, bounce: 0.1 });
  });

  test("no spring overshoots visibly", () => {
    for (const s of Object.values(spring)) expect(s.bounce).toBeLessThanOrEqual(MAX_BOUNCE);
  });

  test("ease and stagger", () => {
    expect(ease.out).toEqual([0.2, 0, 0, 1]);
    expect(stagger.list).toEqual({ each: 0.024, maxItems: 8 });
  });

  test("streamed text trails what arrived by at most the slower duration (ADR-091)", () => {
    expect(stream).toEqual({ maxLag: 0.24, wordMax: 24 });
  });

  test("exit is 0.75× the enter duration", () => {
    expect(exitDuration(duration.slower)).toBeCloseTo(0.18, 10);
  });
});

describe("reduced motion", () => {
  const reduced = motionTokens(true);

  test("every spring becomes an 80 ms opacity tween", () => {
    for (const t of Object.values(reduced.spring)) {
      expect(t).toEqual({ type: "tween", duration: 0.08, ease: [0.2, 0, 0, 1] });
    }
  });

  test("no travel, no stagger, no pan inertia", () => {
    expect(reduced.travel).toBe(0);
    expect(reduced.stagger.list.each).toBe(0);
    expect(reduced.panInertia).toBe(false);
  });

  test("no pop scale and no tilt (ADR-033)", () => {
    expect(reduced.popScale).toBe(1);
    expect(reduced.tiltMax).toBe(0);
  });

  test("full motion keeps springs and travel", () => {
    const full = motionTokens(false);
    expect(full.spring.gentle).toBe(spring.gentle);
    expect(full.travel).toBe(8);
    expect(full.panInertia).toBe(true);
  });
});

describe("CSS motion tokens", () => {
  test("tokens.css durations and easing equal motion.ts", async () => {
    const { readFileSync } = await import("node:fs");
    const css = readFileSync(new URL("../src/tokens.css", import.meta.url), "utf8");
    const root = css.slice(0, css.indexOf("}"));
    const ms = (name: string) => Number(new RegExp(`--duration-${name}:\\s*(\\d+)ms`).exec(root)?.[1]) / 1000;
    for (const [name, seconds] of Object.entries(duration)) expect(ms(name)).toBe(seconds);
    expect(root).toContain(`--ease-out: cubic-bezier(${ease.out.join(", ")});`);
  });

  test("ADR-033 press, lift and run values equal motion.ts", async () => {
    const { readFileSync } = await import("node:fs");
    const { press, lift, run } = await import("../src/motion");
    const css = readFileSync(new URL("../src/tokens.css", import.meta.url), "utf8");
    const root = css.slice(0, css.indexOf("}"));
    expect(root).toContain(`--press-scale: ${press.scale};`);
    expect(root).toContain(`--lift: ${lift.y}px;`);
    expect(root).toContain(`--run-loop: ${run.loop}s;`);
    expect(root).toContain(`--sweep-duration: ${run.sweep}s;`);
  });

  test("ADR-100 marquee lap equals motion.ts", async () => {
    const { readFileSync } = await import("node:fs");
    const { marquee } = await import("../src/motion");
    const css = readFileSync(new URL("../src/tokens.css", import.meta.url), "utf8");
    const root = css.slice(0, css.indexOf("}"));
    expect(root).toContain(`--auth-marquee-loop: ${marquee.loop}s;`);
    // Slow enough to read: a lap is never under twenty seconds.
    expect(marquee.loop).toBeGreaterThanOrEqual(20);
  });
});

describe("ADR-086 Build motion", () => {
  test("tokens.css mirrors the build sequence, drawer, rises and settle curve", async () => {
    const { readFileSync } = await import("node:fs");
    const { build, liquid, stagger } = await import("../src/motion");
    const css = readFileSync(new URL("../src/tokens.css", import.meta.url), "utf8");
    const root = css.slice(0, css.indexOf("}"));
    expect(root).toContain(`--motion-build-step: ${Math.round(stagger.build.each * 1000)}ms;`);
    expect(root).toContain(`--motion-drawer: ${Math.round(build.drawer.visualDuration * 1000)}ms;`);
    expect(root).toContain(`--motion-rise-screen: ${build.screen.rise}px;`);
    expect(root).toContain(`--motion-rise-card: ${liquid.rise}px;`);
    expect(root).toContain(`--ease-settle: cubic-bezier(${build.settle.join(", ")});`);
    expect(build.drawer.bounce).toBe(0);
  });

  test("reduced motion stops the sequence and every rise", async () => {
    const { readFileSync } = await import("node:fs");
    const css = readFileSync(new URL("../src/tokens.css", import.meta.url), "utf8");
    const reduced = css.slice(css.indexOf("@media (prefers-reduced-motion: reduce)"));
    const block = reduced.slice(0, reduced.indexOf("}"));
    expect(block).toContain("--motion-build-step: 0ms;");
    expect(block).toContain("--motion-rise-screen: 0px;");
    expect(block).toContain("--motion-rise-card: 0px;");
    expect(block).toContain("--motion-drawer: 80ms;");
  });

  test("ADR-098: the theme icon swap is mirrored, and reduced motion keeps only the fade", async () => {
    const { readFileSync } = await import("node:fs");
    const { swap } = await import("../src/motion");
    const css = readFileSync(new URL("../src/tokens.css", import.meta.url), "utf8");
    const root = css.slice(0, css.indexOf("}"));
    expect(root).toContain(`--motion-swap-turn: ${swap.turn}deg;`);
    expect(root).toContain(`--motion-swap-scale: ${swap.scale};`);
    const reduced = css.slice(css.indexOf("@media (prefers-reduced-motion: reduce)"));
    const block = reduced.slice(0, reduced.indexOf("}"));
    expect(block).toContain("--motion-swap-turn: 0deg;");
    expect(block).toContain("--motion-swap-scale: 1;");
  });
});

describe("ADR-082 motion modes", () => {
  test("expressive settles visibly but never wobbles; reduced motion removes rise and cascade", async () => {
    const { liquid, MAX_EXPRESSIVE_BOUNCE } = await import("../src/motion");
    expect(liquid.productive).toEqual({ type: "spring", visualDuration: 0.18, bounce: 0 });
    expect(liquid.expressive.bounce).toBeLessThanOrEqual(MAX_EXPRESSIVE_BOUNCE);
    const reduced = motionTokens(true).liquid;
    expect(reduced.rise).toBe(0);
    expect(reduced.cascade).toBe(0);
    expect(reduced.expressive).toEqual({ type: "tween", duration: 0.08, ease: [0.2, 0, 0, 1] });
  });
});

describe("enter and exit transitions", () => {
  test("travel springs, opacity eases (opacity never uses a spring)", async () => {
    const { enterTransition, exitTransition } = await import("../src/motion");
    const full = enterTransition(motionTokens(false));
    expect(full.y).toEqual(spring.gentle);
    expect(full.opacity).toEqual({ type: "tween", duration: 0.24, ease: [0.2, 0, 0, 1] });
    expect(exitTransition(motionTokens(false))).toEqual({ type: "tween", duration: 0.18, ease: [0.2, 0, 0, 1] });
  });

  test("reduced motion: everything is an 80 ms tween", async () => {
    const { enterTransition, exitTransition } = await import("../src/motion");
    const reduced = enterTransition(motionTokens(true));
    for (const t of [reduced.y, reduced.x, reduced.opacity, exitTransition(motionTokens(true))]) {
      expect(t).toEqual({ type: "tween", duration: 0.08, ease: [0.2, 0, 0, 1] });
    }
  });
});
