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

/** Where the camera is: quick between the first two keys, then a slow even drift, then eased moves. */
export function cameraAt(keys: readonly CameraKey[], t: number): number[] {
  let i = 0;
  while (i < keys.length - 2 && t >= (keys[i + 1]?.[0] ?? 0)) i++;
  const a = keys[i] as CameraKey;
  const b = keys[i + 1] as CameraKey;
  const span = b[0] - a[0];
  const x = (t - a[0]) / span;
  const k = i === 0 ? out(x) : span > 1.2 ? clamp(x) : inOut(x);
  return a.slice(1).map((v, n) => v + ((b[n + 1] ?? 0) - v) * k);
}

interface Cue {
  el: HTMLElement;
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
      return { el, at, extra };
    });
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
      swap: cues(el, "swap"),
      sweep: cues(el, "sweep"),
      shimmer: cues(el, "shimmer"),
      thrown: cues(el, "throw"),
      fill: cues(el, "fill"),
      move: cues(el, "move"),
      light: [...el.querySelectorAll<HTMLElement>(".fm-light")],
    };
    start += shot.length;
    return shot;
  });

  const draw = (shot: (typeof shots)[number], t: number, whole: number) => {
    const [x = 0, y = 0, rx = 0, ry = 0, rz = 0, s = 1] = cameraAt(shot.camera, t);
    if (shot.cam)
      shot.cam.style.transform = `translate3d(${x * side * travel}px, ${y}px, 0) rotateX(${rx}deg) rotateY(${ry * side}deg) rotateZ(${rz * side}deg) scale(${s})`;
    for (const { el, at } of shot.land) {
      const k = (t - at) / F.land.settle;
      const p = settle(k);
      el.style.opacity = String(clamp((t - at) / F.land.fade));
      el.style.transform = k >= 1 ? "none" : `translate3d(0, ${F.land.y * (1 - p)}px, ${F.land.z * (1 - p)}px)`;
      el.style.setProperty("--lift", String(clamp(1 - k)));
    }
    for (const { el, at } of shot.show) el.style.opacity = String(clamp((t - at) / 0.25));
    for (const { el, at } of shot.hide) el.style.opacity = String(1 - clamp((t - at) / 0.15));
    for (const { el, at, extra } of shot.swap) {
      const [from = 0, to = 0] = extra;
      const k = inOut((t - at - to * F.swap.stagger) / F.swap.time);
      const lift = Math.sin(Math.PI * k) * (to < from ? 1 : 0.35);
      el.style.transform = `translate3d(0, ${(from + (to - from) * k) * 100}%, ${lift * F.swap.lift}px)`;
      el.style.zIndex = String(10 - to);
      el.style.setProperty("--swap", String(lift));
    }
    for (const { el, at } of shot.sweep) {
      const k = (t - at) / F.sweep;
      const on = k > 0 && k < 1;
      el.style.opacity = on ? String(Math.sin(Math.PI * k)) : "0";
      if (on) el.style.transform = `translateX(${(-60 + 120 * k) * side}%)`;
    }
    for (const { el, at } of shot.shimmer) {
      const k = ((((t - at) / F.shimmer) % 1) + 1) % 1;
      el.style.backgroundPosition = `${rtl ? 200 * k - 50 : 150 - 200 * k}% 0`;
    }
    for (const { el, at, extra } of shot.thrown) {
      const [fx = 0, fy = 0, turn = 0] = extra;
      const k = (t - at) / F.throw.time;
      const away = 1 - out(k);
      el.style.opacity = String(clamp((t - at) / F.land.fade));
      el.style.transform =
        k >= 1
          ? "none"
          : `translate3d(${fx * away * side}px, ${fy * away}px, ${F.throw.z * Math.sqrt(away)}px) rotateZ(${turn * away * side}deg)`;
      el.style.setProperty("--lift", String(clamp(1 - k)));
    }
    for (const { el, at, extra } of shot.fill) el.style.transform = `scaleX(${inOut((t - at) / (extra[0] ?? 1))})`;
    for (const { el, at } of shot.move) {
      // One column over: 100% of itself plus the gap, which the stylesheet owns.
      const k = inOut((t - at) / F.swap.time);
      const lift = Math.sin(Math.PI * k);
      el.style.transform = `translate3d(calc((100% + var(--fm-gap)) * ${k * side}), 0, ${lift * F.swap.lift * 1.6}px) rotateZ(${lift * 3 * side}deg)`;
      el.style.setProperty("--swap", String(lift));
    }
    for (const el of shot.light) {
      const k = (whole / F.light) % 1;
      el.style.transform = `translate3d(${(Math.sin(k * Math.PI * 2) * 9 - 4) * side}%, ${Math.cos(k * Math.PI * 2) * 5}%, 0)`;
    }
  };

  let at = 0;
  const seek = (time: number) => {
    at = ((time % FILM_LENGTH) + FILM_LENGTH) % FILM_LENGTH;
    for (const shot of shots) {
      const t = at - shot.start;
      // The last shot also holds under the first one while the film starts again.
      const wraps = shot === shots.at(-1) && at < F.cut;
      const on = (t >= 0 && t < shot.length + F.cut) || wraps;
      shot.el.style.visibility = on ? "visible" : "hidden";
      if (!on) continue;
      shot.el.style.opacity = wraps ? "1" : String(clamp(t / F.cut));
      shot.el.style.zIndex = wraps ? "0" : t < shot.length ? "2" : "1";
      draw(shot, wraps ? shot.length : Math.min(t, shot.length), at);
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
