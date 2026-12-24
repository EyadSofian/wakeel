import { type CameraKey, film as F } from "../../../motion";

/**
 * The film's player. The whole picture is a function of one number, the second it is at, so any frame can
 * be asked for: that is what the pause button, reduced motion and the tests rely on. Cues sit on the
 * elements as data attributes, written by HeroFilm from `motion.ts`.
 */
type ShotId = keyof typeof F.shots;
export const SHOT_IDS = Object.keys(F.shots) as ShotId[];
export const FILM_LENGTH = SHOT_IDS.reduce((n, id) => n + F.shots[id].length, 0);

/** The frame shown when nothing may move: the customer has their answer. */
export const STILL =
  SHOT_IDS.slice(0, SHOT_IDS.indexOf("act")).reduce((n, id) => n + F.shots[id].length, 0) + F.shots.act.done + 1.6;

/** How much faster than even the camera comes in. Three is the most that keeps the curve inside its keys. */
const ARRIVE = 2.4;

const clamp = (x: number) => Math.min(1, Math.max(0, x));
const out = (x: number) => 1 - (1 - clamp(x)) ** 4;
const inOut = (x: number) => {
  const k = clamp(x);
  return k < 0.5 ? 4 * k ** 3 : 1 - (2 - 2 * k) ** 3 / 2;
};
/** Lands with one small bounce past its place. */
const settle = (x: number) => {
  const k = clamp(x);
  return k === 1 ? 1 : 1 - Math.exp(-6.5 * k) * Math.cos(k * 7.5);
};

/**
 * Where the camera is. One smooth curve runs through all the keys, so it changes pace at a key but never
 * stops there: a camera that eases to rest at every key looks like a film that hangs. The curve does not
 * pass its keys (monotone cubic). After the last key it keeps its heading, for the cross-fade.
 */
export function cameraAt(keys: readonly CameraKey[], t: number): number[] {
  const last = keys.length - 1;
  const at = (i: number) => keys[i] as CameraKey;
  const slope = (i: number, n: number) => ((at(i + 1)[n] ?? 0) - (at(i)[n] ?? 0)) / (at(i + 1)[0] - at(i)[0]);
  const pace = (i: number, n: number) => {
    // It arrives fast, and leaves the shot at the pace it had.
    if (i === 0) return slope(0, n) * ARRIVE;
    if (i === last) return slope(last - 1, n);
    const before = slope(i - 1, n);
    const after = slope(i, n);
    return before * after <= 0 ? 0 : (2 * before * after) / (before + after);
  };
  let i = 0;
  while (i < last - 1 && t >= at(i + 1)[0]) i++;
  const span = at(i + 1)[0] - at(i)[0];
  const x = (t - at(i)[0]) / span;
  return [1, 2, 3, 4, 5, 6].map((n) => {
    const a = at(i)[n] ?? 0;
    const b = at(i + 1)[n] ?? 0;
    if (x > 1) return b + pace(last, n) * (t - at(last)[0]);
    return (
      a * (1 + 2 * x) * (1 - x) ** 2 +
      pace(i, n) * span * x * (1 - x) ** 2 +
      b * x ** 2 * (3 - 2 * x) +
      pace(i + 1, n) * span * x ** 2 * (x - 1)
    );
  });
}

interface Cue {
  el: HTMLElement;
  /** Its shadow in the air, if it has one. Its opacity changes, not the shadow: a new shadow is a new painting. */
  air: HTMLElement | null;
  at: number;
  extra: number[];
}

export interface FilmPlayer {
  seek: (t: number) => void;
  play: () => void;
  pause: () => void;
  stop: () => void;
}

export function filmPlayer(root: HTMLElement, rtl: boolean): FilmPlayer {
  const side = rtl ? -1 : 1;
  const world = root.querySelector<HTMLElement>(".fm__world");
  const cues = (scope: HTMLElement, name: string): Cue[] =>
    [...scope.querySelectorAll<HTMLElement>(`[data-${name}]`)].map((el) => {
      const [at = 0, ...extra] = (el.dataset[name] ?? "0").split(",").map(Number);
      const air = el.querySelector<HTMLElement>(name === "land" || name === "throw" ? ":scope > .fm-air" : ".fm-air");
      return { el, air, at, extra };
    });
  // A style is written only when it changes, so what has landed costs nothing.
  const written = new WeakMap<HTMLElement, Record<string, string>>();
  const put = (el: HTMLElement, name: "opacity" | "transform" | "zIndex" | "visibility", value: string) => {
    const had = written.get(el) ?? {};
    if (had[name] === value) return;
    had[name] = value;
    written.set(el, had);
    el.style[name] = value;
  };
  let start = 0;
  let travel = 1;
  const shots = SHOT_IDS.map((id) => {
    const el = root.querySelector<HTMLElement>(`[data-shot="${id}"]`);
    if (!el) throw new Error(`film shot ${id} is missing`);
    const shot = {
      id,
      el,
      start,
      length: F.shots[id].length,
      camera: F.shots[id].camera as readonly CameraKey[],
      cam: el.querySelector<HTMLElement>(".fm-cam"),
      land: cues(el, "land"),
      show: cues(el, "show"),
      hide: cues(el, "hide"),
      pop: cues(el, "pop"),
      swap: cues(el, "swap"),
      sweep: cues(el, "sweep"),
      shimmer: cues(el, "shimmer"),
      thrown: cues(el, "throw"),
      fill: cues(el, "fill"),
      move: cues(el, "move"),
      light: [...el.querySelectorAll<HTMLElement>(".fm-light")],
      airs: [...el.querySelectorAll<HTMLElement>(".fm-air")],
    };
    start += shot.length;
    return shot;
  });

  const draw = (shot: (typeof shots)[number], t: number, whole: number) => {
    const [x = 0, y = 0, rx = 0, ry = 0, rz = 0, s = 1] = cameraAt(shot.camera, t);
    if (shot.cam)
      put(
        shot.cam,
        "transform",
        `translate3d(${x * side * travel}px, ${y}px, 0) rotateX(${rx}deg) rotateY(${ry * side}deg) rotateZ(${rz * side}deg) scale(${s})`,
      );
    const lifts = new Map<HTMLElement, number>();
    const lift = (air: HTMLElement | null, k: number) => {
      if (air) lifts.set(air, Math.max(lifts.get(air) ?? 0, k));
    };
    for (const { el, air, at } of shot.land) {
      const k = (t - at) / F.land.settle;
      const p = settle(k);
      put(el, "opacity", String(clamp((t - at) / F.land.fade)));
      put(el, "transform", `translate3d(0, ${F.land.y * (1 - p)}px, ${F.land.z * (1 - p)}px)`);
      lift(air, clamp(1 - k));
    }
    for (const { el, at } of shot.show) put(el, "opacity", String(clamp((t - at) / 0.25)));
    for (const { el, at } of shot.hide) put(el, "opacity", String(1 - clamp((t - at) / 0.15)));
    for (const { el, at } of shot.pop) {
      put(el, "opacity", String(clamp((t - at) / F.land.fade)));
      put(el, "transform", `scale(${F.pop.from + (1 - F.pop.from) * settle((t - at) / F.pop.time)})`);
    }
    for (const { el, air, at, extra } of shot.swap) {
      const [from = 0, to = 0] = extra;
      const k = inOut((t - at - to * F.swap.stagger) / F.swap.time);
      const up = Math.sin(Math.PI * k) * (to < from ? 1 : 0.35);
      put(el, "transform", `translate3d(0, ${(from + (to - from) * k) * 100}%, ${up * F.swap.lift}px)`);
      put(el, "zIndex", String(10 - to));
      lift(air, up);
    }
    for (const { el, at } of shot.sweep) {
      const k = (t - at) / F.sweep;
      const on = k > 0 && k < 1;
      put(el, "opacity", on ? String(Math.min(1, Math.sin(Math.PI * k) * 1.6)) : "0");
      if (on) put(el, "transform", `translateX(${(-90 + 180 * inOut(k)) * side}%)`);
    }
    for (const { el, at } of shot.shimmer) {
      if (t < at) continue;
      const k = ((t - at) / F.shimmer) % 1;
      el.style.backgroundPosition = `${rtl ? 200 * k - 50 : 150 - 200 * k}% 0`;
    }
    for (const { el, air, at, extra } of shot.thrown) {
      const [fx = 0, fy = 0, turn = 0] = extra;
      const k = (t - at) / F.throw.time;
      const away = 1 - out(k);
      put(el, "opacity", String(clamp((t - at) / F.land.fade)));
      put(
        el,
        "transform",
        `translate3d(${fx * away * side}px, ${fy * away}px, ${F.throw.z * Math.sqrt(away)}px) rotateZ(${turn * away * side}deg)`,
      );
      lift(air, clamp(1 - k));
    }
    for (const { el, at, extra } of shot.fill) put(el, "transform", `scaleX(${inOut((t - at) / (extra[0] ?? 1))})`);
    for (const { el, air, at } of shot.move) {
      // One column over: 100% of itself plus the gap, which the stylesheet owns.
      const k = inOut((t - at) / F.swap.time);
      const up = Math.sin(Math.PI * k);
      put(
        el,
        "transform",
        `translate3d(calc((100% + var(--fm-gap)) * ${k * side}), 0, ${up * F.swap.lift * 1.6}px) rotateZ(${up * 3 * side}deg)`,
      );
      lift(air, up);
    }
    for (const air of shot.airs) put(air, "opacity", String(lifts.get(air) ?? 0));
    for (const el of shot.light) {
      const k = (whole / F.light) % 1;
      put(
        el,
        "transform",
        `translate3d(${(Math.sin(k * Math.PI * 2) * 9 - 4) * side}%, ${Math.cos(k * Math.PI * 2) * 5}%, 0)`,
      );
    }
  };

  let at = 0;
  const seek = (time: number) => {
    at = ((time % FILM_LENGTH) + FILM_LENGTH) % FILM_LENGTH;
    for (const shot of shots) {
      const t = at - shot.start;
      // The last shot also holds under the first one while the film starts again.
      const wraps = shot === shots.at(-1) && at < F.cut;
      // The next shot is painted under the one that is showing, so the cut does not wait for it.
      const until = (shot.start - at + FILM_LENGTH) % FILM_LENGTH;
      const warm = until > 0 && until < F.warm;
      const on = (t >= 0 && t < shot.length + F.cut) || wraps;
      put(shot.el, "visibility", on || warm ? "visible" : "hidden");
      if (!on && !warm) continue;
      if (warm && !on) {
        put(shot.el, "opacity", "1");
        put(shot.el, "zIndex", "0");
        draw(shot, 0, at);
        continue;
      }
      put(shot.el, "opacity", wraps ? "1" : String(clamp(t / F.cut)));
      put(shot.el, "zIndex", wraps ? "1" : t < shot.length ? "3" : "2");
      // The shot that is leaving goes on moving under the cross-fade.
      draw(shot, wraps ? shot.length + at : t, at);
    }
  };

  let raf = 0;
  let last = 0;
  const frame = (now: number) => {
    // A tab that slept does not jump ahead.
    seek(at + Math.min(0.1, (now - last) / 1000));
    last = now;
    raf = requestAnimationFrame(frame);
  };
  const pause = () => {
    cancelAnimationFrame(raf);
    raf = 0;
  };
  const play = () => {
    if (raf) return;
    last = performance.now();
    raf = requestAnimationFrame(frame);
  };

  const fit = new ResizeObserver(() => {
    if (!world) return;
    // Covers the stage.
    const k = Math.max(root.clientWidth / world.offsetWidth, root.clientHeight / world.offsetHeight);
    root.style.setProperty("--fm-k", String(k));
    // The phone's frame is narrower, so the camera's sideways travel shrinks with it.
    travel = world.offsetWidth / F.width;
  });
  fit.observe(root);
  return {
    seek,
    play,
    pause,
    stop: () => {
      pause();
      fit.disconnect();
    },
  };
}
