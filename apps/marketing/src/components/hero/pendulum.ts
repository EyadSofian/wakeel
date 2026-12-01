/**
 * Pure model of the hero's rope-and-mark interaction: the swing, and how its sweep wipes one phrase
 * into the next. No DOM here, so it is unit-tested with a fake clock (`pendulum.test.ts`).
 *
 * Angles are radians from vertical; positive means the mark hangs to the right of the anchor.
 */
import { pendulum as P } from "../../motion";

export interface Swing {
  angle: number;
  velocity: number;
}

const omega0 = (2 * Math.PI) / P.period;
const stiffness = omega0 * omega0;
/** Resonant push that holds the idle sway near `idleAmplitude` against the damping. */
const idleForce = P.idleAmplitude * P.damping * omega0;

/**
 * Advances the free swing by `dt` seconds (clamped to `maxFrame`) in fixed sub-steps, so the motion
 * does not depend on the frame rate. `time` drives the idle push when `idle` is true.
 */
export function stepSwing(s: Swing, dt: number, time: number, idle: boolean, limit: number = P.maxAngle): Swing {
  let { angle, velocity } = s;
  let remaining = Math.min(Math.max(dt, 0), P.maxFrame);
  let t = time;
  while (remaining > 1e-9) {
    const h = Math.min(P.subStep, remaining);
    const drive = idle ? idleForce * Math.sin(omega0 * t) : 0;
    velocity += (-stiffness * Math.sin(angle) - P.damping * velocity + drive) * h;
    angle += velocity * h;
    if (Math.abs(angle) > limit) {
      angle = Math.sign(angle) * limit;
      velocity = -velocity * 0.25;
    }
    remaining -= h;
    t += h;
  }
  return { angle, velocity };
}

export function clampAngle(angle: number, limit: number = P.maxAngle): number {
  return Math.max(-limit, Math.min(limit, angle));
}

export function clampVelocity(v: number): number {
  return Math.max(-P.maxReleaseVelocity, Math.min(P.maxReleaseVelocity, v));
}

/** Angle of the rope when the pointer is at (dx, dy) from the anchor; above the anchor it pins to a side. */
export function angleFromPointer(dx: number, dy: number, limit: number = P.maxAngle): number {
  if (dy <= 1) return Math.sign(dx || 1) * limit;
  return clampAngle(Math.atan2(dx, dy), limit);
}

/** The widest swing for a phrase: a little past where the rope clears it, never past maxAngle. */
export function swingLimit(clear: number): number {
  return Math.min(P.maxAngle, clear + P.swingBeyondClear);
}

/** Release velocity from recent (time, angle) samples, oldest first. */
export function releaseVelocity(samples: readonly { t: number; angle: number }[]): number {
  const last = samples.at(-1);
  if (!last) return 0;
  const first = samples.find((s) => last.t - s.t <= P.velocityWindow) ?? last;
  const span = last.t - first.t;
  if (span <= 0.008) return 0;
  return clampVelocity((last.angle - first.angle) / span);
}

/**
 * The smallest angle at which the rope line, drawn from the anchor, passes entirely beside a box
 * (the phrase), on either side. Coordinates are relative to the anchor, y downwards.
 */
export function clearAngle(box: { left: number; right: number; top: number }): number {
  const top = Math.max(box.top, 1);
  const reach = Math.max(Math.abs(box.left), Math.abs(box.right));
  return Math.min(Math.atan2(reach, top) + P.clearMargin, P.maxAngle - 0.12);
}

export type Side = -1 | 0 | 1;

/**
 * `armed` is the side the sweep started from (0: no sweep). The phrase after `index` shows on the
 * armed side of the line through the anchor at angle `edge`. The edge only moves forward, so a
 * swing back does not un-wipe; a partial wipe is finished or undone once the swing settles.
 */
export interface Reveal {
  index: number;
  armed: Side;
  edge: number;
  calmFor: number;
  lastCommit: number;
  auto: "finish" | "retract" | null;
  /** Where the edge was when an automatic finish or retract began. */
  autoFrom: number;
}

export const initialReveal = (index = 0): Reveal => ({
  index,
  armed: 0,
  edge: 0,
  calmFor: 0,
  lastCommit: Number.NEGATIVE_INFINITY,
  auto: null,
  autoFrom: 0,
});

/** `auto`: a free or dragged swing. `script-arm`: scripted swing, no re-arm after a change. `none`: never arm. */
export type ArmMode = "auto" | "script-arm" | "none";

export interface RevealInput {
  angle: number;
  clear: number;
  dt: number;
  now: number;
  calm: boolean;
  mode: ArmMode;
  count: number;
  /** In a scripted swing, the only side that may arm. */
  armSide?: Side;
}

/** How far the next phrase is wiped in, 0–1. */
export function progress(r: Reveal, clear: number): number {
  if (r.armed === 0 || clear <= 0) return 0;
  const p = r.armed > 0 ? (clear - r.edge) / (2 * clear) : (r.edge + clear) / (2 * clear);
  return Math.max(0, Math.min(1, p));
}

const sideOf = (angle: number): Side => (angle > 0 ? 1 : angle < 0 ? -1 : 0);

export function updateReveal(r: Reveal, i: RevealInput): Reveal {
  const next: Reveal = { ...r };
  if (next.armed === 0) {
    next.calmFor = 0;
    const sideOk = i.armSide === undefined || sideOf(i.angle) === i.armSide;
    if (i.mode !== "none" && sideOk && Math.abs(i.angle) >= i.clear) {
      next.armed = sideOf(i.angle);
      next.edge = i.angle;
    }
    return next;
  }

  const s = next.armed;
  // Forward is towards the other side: decreasing angle when armed on the right.
  const further = (a: number, b: number) => (s > 0 ? Math.min(a, b) : Math.max(a, b));
  if (next.auto === "retract") {
    // A new throw that reaches past where the retract began takes over again.
    if (s > 0 ? i.angle < next.autoFrom : i.angle > next.autoFrom) {
      next.auto = null;
      next.edge = i.angle;
    } else {
      next.edge += s * P.settleSpeed * i.dt;
      if (s > 0 ? next.edge >= i.clear : next.edge <= -i.clear) {
        return { ...next, armed: 0, edge: 0, auto: null, calmFor: 0 };
      }
    }
  } else if (next.auto === "finish") {
    next.edge = further(next.edge - s * P.settleSpeed * i.dt, i.angle);
  } else {
    next.edge = further(next.edge, i.angle);
  }

  const full = s > 0 ? next.edge <= -i.clear : next.edge >= i.clear;
  if (full) {
    next.edge = -s * i.clear;
    if (i.now - next.lastCommit < P.cooldown) return next;
    const rearm = i.mode === "auto" && sideOf(i.angle) === -s && Math.abs(i.angle) >= i.clear;
    return {
      index: (next.index + 1) % i.count,
      armed: rearm ? (-s as Side) : 0,
      edge: rearm ? i.angle : 0,
      calmFor: 0,
      lastCommit: i.now,
      auto: null,
      autoFrom: 0,
    };
  }

  next.calmFor = i.calm ? next.calmFor + i.dt : 0;
  const p = progress(next, i.clear);
  if (next.auto === null && next.calmFor >= P.settleAfter && p > 0 && p < 1) {
    next.auto = p >= 0.5 ? "finish" : "retract";
    next.autoFrom = next.edge;
  }
  return next;
}

/**
 * clip-path polygon (px, relative to the stage) for the incoming phrase: the armed side of the line
 * through the anchor (ax, ay) at angle `edge`. The anchor may sit above the stage (ay < 0), as it does
 * in the hero, so the rope enters from the top edge at an angle. Empty when nothing is wiped in.
 */
export function clipPath(r: Reveal, clear: number, ax: number, width: number, ay = 0): string {
  if (progress(r, clear) <= 0) return "polygon(0px 0px, 0px 0px, 0px 0px)";
  const far = 6000;
  const px = ax + far * Math.sin(r.edge);
  const py = ay + far * Math.cos(r.edge);
  const outer = r.armed > 0 ? width + far : -far;
  const f = (n: number) => `${n.toFixed(1)}px`;
  return `polygon(${f(ax)} ${f(ay - 1)}, ${f(outer)} ${f(ay - 1)}, ${f(outer)} ${f(py)}, ${f(px)} ${f(py)})`;
}

/** Scripted "Next message" swing: from `from` out to the clear side, across, then home to rest. */
export function scriptedAngle(
  t: number,
  from: number,
  side: 1 | -1,
  clear: number,
): { angle: number; mode: ArmMode; armSide: Side; done: boolean } {
  const { out, across, home, overshoot } = P.script;
  const reach = Math.min(clear + overshoot, P.maxAngle);
  const ease = (x: number) => (x < 0.5 ? 2 * x * x : 1 - (-2 * x + 2) ** 2 / 2);
  if (t < out)
    return { angle: from + (side * reach - from) * ease(t / out), mode: "script-arm", armSide: side, done: false };
  if (t < out + across) {
    const k = ease((t - out) / across);
    return { angle: side * reach - 2 * side * reach * k, mode: "script-arm", armSide: side, done: false };
  }
  if (t < out + across + home) {
    const k = ease((t - out - across) / home);
    return { angle: -side * reach * (1 - k), mode: "none", armSide: 0, done: false };
  }
  return { angle: 0, mode: "none", armSide: 0, done: true };
}
