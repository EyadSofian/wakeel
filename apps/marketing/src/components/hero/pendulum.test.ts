import { describe, expect, it } from "vitest";
import { pendulum as P } from "../../motion";
import {
  angleFromPointer,
  clearAngle,
  clipPath,
  initialReveal,
  progress,
  type Reveal,
  releaseVelocity,
  type Swing,
  scriptedAngle,
  stepSwing,
  updateReveal,
} from "./pendulum";

function run(seconds: number, fps: number, start: Swing, idle = false): Swing {
  let s = start;
  const dt = 1 / fps;
  for (let t = 0; t < seconds; t += dt) s = stepSwing(s, dt, t, idle);
  return s;
}

describe("stepSwing", () => {
  it("does not depend on the frame rate", () => {
    const a = run(2, 60, { angle: 0.8, velocity: 0 });
    const b = run(2, 144, { angle: 0.8, velocity: 0 });
    expect(Math.abs(a.angle - b.angle)).toBeLessThan(0.02);
  });

  it("settles under damping", () => {
    const s = run(12, 60, { angle: 1.2, velocity: 0 });
    expect(Math.abs(s.angle)).toBeLessThan(0.05);
  });

  it("never passes the maximum angle, even from a violent throw", () => {
    let s: Swing = { angle: 0, velocity: 80 };
    for (let i = 0; i < 300; i++) {
      s = stepSwing(s, 1 / 60, i / 60, false);
      expect(Math.abs(s.angle)).toBeLessThanOrEqual(P.maxAngle + 1e-9);
    }
  });

  it("simulates at most maxFrame after a long pause", () => {
    const a = stepSwing({ angle: 0.5, velocity: 0 }, 5, 0, false);
    const b = stepSwing({ angle: 0.5, velocity: 0 }, P.maxFrame, 0, false);
    expect(a).toEqual(b);
  });

  it("holds a small idle sway well inside the text", () => {
    const s = run(30, 60, { angle: 0, velocity: 0 }, true);
    let peak = Math.abs(s.angle);
    let cur = s;
    for (let i = 0; i < 240; i++) {
      cur = stepSwing(cur, 1 / 60, 30 + i / 60, true);
      peak = Math.max(peak, Math.abs(cur.angle));
    }
    expect(peak).toBeGreaterThan(P.idleAmplitude * 0.5);
    expect(peak).toBeLessThan(P.idleAmplitude * 2);
  });
});

describe("pointer helpers", () => {
  it("maps the pointer to a clamped rope angle", () => {
    expect(angleFromPointer(0, 100)).toBe(0);
    expect(angleFromPointer(100, 100)).toBeCloseTo(Math.PI / 4);
    expect(angleFromPointer(-50, -10)).toBe(-P.maxAngle);
  });

  it("measures release velocity over the recent window and caps it", () => {
    expect(releaseVelocity([])).toBe(0);
    const v = releaseVelocity([
      { t: 0, angle: 0 },
      { t: 0.05, angle: 0.1 },
      { t: 0.1, angle: 0.2 },
    ]);
    expect(v).toBeCloseTo(2);
    expect(
      releaseVelocity([
        { t: 0, angle: 0 },
        { t: 0.05, angle: 5 },
      ]),
    ).toBe(P.maxReleaseVelocity);
  });

  it("finds the angle that clears the phrase box", () => {
    const c = clearAngle({ left: -200, right: 200, top: 200 });
    expect(c).toBeCloseTo(Math.PI / 4 + P.clearMargin);
  });
});

const CLEAR = 0.8;
const base = { clear: CLEAR, dt: 1 / 60, calm: false, mode: "auto" as const, count: 8 };

function sweep(r: Reveal, from: number, to: number, startTime: number, steps = 60): Reveal {
  let cur = r;
  for (let i = 0; i <= steps; i++) {
    const angle = from + ((to - from) * i) / steps;
    cur = updateReveal(cur, { ...base, angle, now: startTime + i / 60 });
  }
  return cur;
}

describe("reveal", () => {
  it("never changes the phrase while the mark hangs over the text", () => {
    let r = initialReveal();
    for (let i = 0; i < 600; i++) {
      r = updateReveal(r, { ...base, angle: 0.03 * Math.sin(i / 10), now: i / 60, calm: true });
    }
    expect(r.index).toBe(0);
    expect(r.armed).toBe(0);
    expect(clipPath(r, CLEAR, 300, 600)).toBe("polygon(0px 0px, 0px 0px, 0px 0px)");
  });

  it("arms beyond the clear angle and wipes in the next phrase on a full sweep", () => {
    let r = sweep(initialReveal(), 0, 0.9, 0);
    expect(r.armed).toBe(1);
    expect(progress(r, CLEAR)).toBe(0);
    r = sweep(r, 0.9, 0, 2);
    expect(progress(r, CLEAR)).toBeCloseTo(0.5, 1);
    expect(r.index).toBe(0);
    r = sweep(r, 0, -0.9, 4);
    expect(r.index).toBe(1);
    // A free swing re-arms from the far side so the swing back wipes the following phrase.
    expect(r.armed).toBe(-1);
  });

  it("does not un-wipe when the swing comes back", () => {
    let r = sweep(initialReveal(), 0, 0.9, 0);
    r = sweep(r, 0.9, -0.2, 2);
    const p = progress(r, CLEAR);
    r = sweep(r, -0.2, 0.5, 4);
    expect(progress(r, CLEAR)).toBeCloseTo(p);
  });

  it("finishes a partial wipe once the swing settles past half", () => {
    let r = sweep(initialReveal(), 0, 0.9, 0);
    r = sweep(r, 0.9, -0.3, 2);
    for (let i = 0; i < 300 && r.index === 0; i++) {
      r = updateReveal(r, { ...base, angle: 0, calm: true, now: 4 + i / 60 });
    }
    expect(r.index).toBe(1);
    expect(r.armed).toBe(0);
  });

  it("undoes a partial wipe under half", () => {
    let r = sweep(initialReveal(), 0, 0.9, 0);
    r = sweep(r, 0.9, 0.4, 2);
    expect(progress(r, CLEAR)).toBeGreaterThan(0);
    for (let i = 0; i < 300 && r.armed !== 0; i++) {
      r = updateReveal(r, { ...base, angle: 0.5, calm: true, now: 4 + i / 60 });
    }
    expect(r.index).toBe(0);
    expect(r.armed).toBe(0);
  });

  it("waits for the cooldown between two changes", () => {
    let r = sweep(initialReveal(), 0, 0.9, 0);
    r = sweep(r, 0.9, -0.9, 1, 10);
    expect(r.index).toBe(1);
    r = sweep(r, -0.9, 0.9, 1 + 10 / 60, 6);
    expect(r.index).toBe(1);
    r = updateReveal(r, { ...base, angle: 0.9, now: 3 });
    expect(r.index).toBe(2);
  });

  it("advances exactly one phrase per scripted Next and ends at rest, unarmed", () => {
    let r = initialReveal(3);
    for (let t = 0; t < 2.5; t += 1 / 60) {
      const s = scriptedAngle(t, 0.02, 1, CLEAR);
      r = updateReveal(r, { ...base, angle: s.angle, mode: s.mode, armSide: s.armSide, now: 10 + t });
      if (s.done) break;
    }
    expect(r.index).toBe(4);
    expect(r.armed).toBe(0);
    expect(progress(r, CLEAR)).toBe(0);
  });

  it("wraps to the first phrase", () => {
    let r = sweep(initialReveal(7), 0, 0.9, 0);
    r = sweep(r, 0.9, -0.9, 2);
    expect(r.index).toBe(0);
  });
});
