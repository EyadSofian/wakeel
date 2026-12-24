import { tangle as M } from "../../../motion";

type Point = [number, number];

const TAU = Math.PI * 2;
const clamp = (x: number) => Math.min(1, Math.max(0, x));

/**
 * The three knots. Each row is one wave [turns, width, its phase, height, its phase]; their sum, on top of a
 * slow walk from left to right, is the rope's path in units of the knot's radius. The numbers come from a
 * search for paths with 8 to 11 clear crossings and no sharp bend, so every loop stays round and readable.
 */
const KNOTS: readonly (readonly (readonly [number, number, number, number, number])[])[] = [
  [
    [1, -0.106, 0.635, 0.228, 3.169],
    [2, -0.388, 4.224, 0.256, 1.991],
    [3, -0.173, 5.67, -0.207, -0.766],
    [4, -0.688, 0.274, -0.958, 5.088],
  ],
  [
    [1, 0.086, -0.051, -0.515, 0.689],
    [2, -0.204, 3.498, -0.344, 1.763],
    [3, 0.263, 0.083, 0.254, 3.575],
    [4, 0.999, 2.089, 0.604, 0.786],
  ],
  [
    [1, 0.624, 5.656, -0.178, 6.023],
    [2, -0.255, 1.819, -0.43, 1.782],
    [3, -0.048, 6.023, 0.314, 4.727],
    [4, -0.607, 1.691, -0.9, 0.671],
  ],
];

export const KNOT_COUNT = KNOTS.length;

/** How far to each side of its centre a knot's path reaches, in radii. */
const SPAN = 1.72;

const ease = (x: number) => clamp(x) ** 2 * (3 - 2 * clamp(x));

/** Knot `index` around `at`, going in on the left and out on the right. */
export function knotPoints(index: number, at: Point, radius: number): Point[] {
  const waves = KNOTS[index % KNOTS.length] ?? [];
  return Array.from({ length: 301 }, (_, i) => {
    const t = i / 300;
    // The waves swell on the way in and die away on the way out; meanwhile the walk almost stops.
    const e = ease((t - 0.1) / 0.16) * ease((0.9 - t) / 0.16);
    let x = (2 * t - 1) * (SPAN * (1 - e) + 0.35 * e);
    let y = 0;
    for (const [k, ax, px, ay, py] of waves) {
      x += e * ax * Math.sin(TAU * k * t + px);
      y += e * ay * Math.sin(TAU * k * t + py);
    }
    return [at[0] + radius * x, at[1] + radius * y];
  });
}

/** The same line with a point every `step` px. */
function resample(line: Point[], step: number): Point[] {
  const out: Point[] = [line[0] as Point];
  let left = step;
  for (let i = 1; i < line.length; i++) {
    let a = line[i - 1] as Point;
    const b = line[i] as Point;
    let d = Math.hypot(b[0] - a[0], b[1] - a[1]);
    while (d >= left && d > 0) {
      a = [a[0] + ((b[0] - a[0]) * left) / d, a[1] + ((b[1] - a[1]) * left) / d];
      out.push(a);
      d -= left;
      left = step;
    }
    left -= d;
  }
  return out;
}

/** Where the rope meets itself: pairs of point indexes, earlier one first. */
export function crossings(p: readonly Point[]): [number, number][] {
  const found: [number, number][] = [];
  const side = (a: Point, b: Point, c: Point) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  for (let i = 0; i < p.length - 1; i++) {
    for (let j = i + 3; j < p.length - 1; j++) {
      const [a, b, c, d] = [p[i], p[i + 1], p[j], p[j + 1]] as [Point, Point, Point, Point];
      if (Math.abs(a[0] - c[0]) > 14 || Math.abs(a[1] - c[1]) > 14) continue;
      if (side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0) found.push([i, j]);
    }
  }
  return found;
}

/**
 * Which length lies on top at each crossing. Going along one rope and alternating over, under, over… always
 * works out for a flat closed drawing, and it is what makes a knot look tied and not just scribbled.
 */
export function weave(pairs: readonly [number, number][]): number[] {
  const visits = pairs.flatMap(([a, b], id) => [
    { at: a, id },
    { at: b, id },
  ]);
  visits.sort((x, y) => x.at - y.at);
  const over: number[] = [];
  visits.forEach((v, n) => {
    if (n % 2 === 0) over[v.id] = v.at;
    else over[v.id] ??= -1;
  });
  return over.map((at, id) => (at >= 0 ? at : (pairs[id]?.[1] ?? 0)));
}

interface Rope {
  points: Point[];
  over: { at: number; last: number }[];
  /** The knots on this rope: centre, reach, and the point after which each one is tied. */
  knots: { at: Point; reach: number; done: number; el: HTMLElement; phase: number }[];
}

/**
 * Draws the rope on `canvas`. The knots sit wherever the page's layout puts `.tg__knot`: side by side they
 * share one rope, stacked on a phone each has its own. The scroll position pulls the rope through.
 */
export function drawTangle(stage: HTMLElement, canvas: HTMLCanvasElement, rtl: boolean): () => void {
  const ctx = canvas.getContext("2d");
  const spots = [...stage.querySelectorAll<HTMLElement>(".tg__knot")];
  if (!ctx || spots.length === 0) return () => {};
  const css = getComputedStyle(stage);
  const colour = (name: string) => css.getPropertyValue(name).trim();
  const tones = [
    colour("--neutral-300"),
    colour("--border-strong"),
    colour("--neutral-150"),
    colour("--neutral-white"),
  ];
  const dark = colour("--neutral-950");
  const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  let raf = 0;
  let visible = false;
  let w = 0;
  let h = 0;
  let thick = 0;
  let ropes: Rope[] = [];

  const measure = () => {
    const box = canvas.getBoundingClientRect();
    w = box.width;
    h = box.height;
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(w * ratio);
    canvas.height = Math.round(h * ratio);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    const rows = new Map<number, { el: HTMLElement; at: Point; radius: number; index: number }[]>();
    spots.forEach((el, index) => {
      const r = el.getBoundingClientRect();
      const row = Math.round(r.top - box.top);
      const spot = {
        el,
        at: [r.left - box.left + r.width / 2, r.top - box.top + r.height / 2] as Point,
        radius: Math.min(r.height * 0.45, r.width / (2 * SPAN)),
        index,
      };
      rows.set(row, [...(rows.get(row) ?? []), spot]);
    });
    thick = w < 700 ? 13 : 18;
    ropes = [...rows.values()].map((row) => {
      const line: Point[] = [];
      const list = [...row].sort((a, b) => a.at[0] - b.at[0]);
      for (const s of list) line.push(...knotPoints(s.index, s.at, s.radius));
      line.unshift([-60, list[0]?.at[1] ?? 0]);
      line.push([w + 60, list.at(-1)?.at[1] ?? 0]);
      let points = resample(line, 4);
      // The reader's side is where the rope starts.
      if (rtl) points = points.reverse();
      const pairs = crossings(points);
      const over = weave(pairs).map((at, id) => ({ at, last: pairs[id]?.[1] ?? 0 }));
      const knots = row.map((s) => {
        let done = 0;
        points.forEach((p, i) => {
          if (Math.hypot(p[0] - s.at[0], p[1] - s.at[1]) < s.radius * 0.6) done = i;
        });
        return { at: s.at, reach: s.radius * 1.5, done: done / points.length, el: s.el, phase: s.index * 2.1 };
      });
      return { points, over, knots };
    });
  };

  const progress = (rope: Rope) => {
    if (still) return 1;
    const top = canvas.getBoundingClientRect().top + (rope.knots[0]?.at[1] ?? 0);
    const seen = (window.innerHeight - top) / (window.innerHeight * 0.75);
    const [a, b] = M.draw;
    return clamp((seen - a) / (b - a));
  };

  const trace = (points: Point[], a: number, b: number, dx: number, dy: number) => {
    ctx.beginPath();
    for (let i = a; i <= b; i++) {
      const p = points[i];
      if (p) ctx.lineTo(p[0] + dx, p[1] + dy);
    }
  };

  /**
   * A round tube: four lines inside each other, each one lighter and nearer the light. Each inner line runs a
   * step longer than the one around it, so a length drawn over the rope leaves no seam at its ends.
   */
  const tube = (points: Point[], a: number, b: number) => {
    const layers = [1, 0.84, 0.56, 0.2];
    layers.forEach((k, i) => {
      trace(points, Math.max(0, a - i), Math.min(points.length - 1, b + i), -thick * 0.03 * i, -thick * 0.055 * i);
      ctx.lineWidth = thick * k;
      ctx.strokeStyle = tones[i] ?? "";
      ctx.stroke();
    });
  };

  const paint = (time: number) => {
    ctx.clearRect(0, 0, w, h);
    ctx.lineJoin = "round";
    for (const rope of ropes) {
      const p = progress(rope);
      const end = Math.floor(p * (rope.points.length - 1));
      for (const k of rope.knots) k.el.toggleAttribute("data-on", p >= k.done * 0.86);
      if (end < 2) continue;
      // Every knot turns a little about its own centre; the turn fades out towards the straight rope.
      const points = still
        ? rope.points
        : rope.points.map((q): Point => {
            for (const k of rope.knots) {
              const dx = q[0] - k.at[0];
              const dy = q[1] - k.at[1];
              const near = clamp(1.6 - (1.6 * Math.hypot(dx, dy)) / k.reach);
              if (near <= 0) continue;
              const a = M.sway * near * Math.sin(time * M.speed + k.phase);
              return [k.at[0] + dx * Math.cos(a) - dy * Math.sin(a), k.at[1] + dx * Math.sin(a) + dy * Math.cos(a)];
            }
            return q;
          });
      ctx.lineCap = "round";
      tube(points.slice(0, end + 1), 0, end);
      ctx.lineCap = "butt";
      const reach = Math.ceil((thick * 1.05) / 4);
      for (const o of rope.over) {
        if (o.last > end) continue;
        const a = Math.max(0, o.at - reach);
        const b = Math.min(end, o.at + reach);
        // The shade of the upper length falls only on the rope beneath it.
        ctx.save();
        ctx.globalCompositeOperation = "source-atop";
        ctx.strokeStyle = dark;
        for (const [wide, alpha] of [
          [1.75, 0.06],
          [1.45, 0.09],
          [1.18, 0.14],
        ] as const) {
          trace(points, a + 2, b - 2, 1, 2);
          ctx.globalAlpha = alpha;
          ctx.lineWidth = thick * wide;
          ctx.stroke();
        }
        ctx.restore();
        tube(points, a, b);
      }
    }
  };

  const loop = (now: number) => {
    if (!visible) return;
    paint(now / 1000);
    raf = requestAnimationFrame(loop);
  };
  const resize = new ResizeObserver(() => {
    measure();
    paint(0);
  });
  resize.observe(stage);
  const seen = new IntersectionObserver(([e]) => {
    visible = Boolean(e?.isIntersecting) && !still;
    cancelAnimationFrame(raf);
    if (visible) raf = requestAnimationFrame(loop);
  });
  seen.observe(stage);
  return () => {
    visible = false;
    cancelAnimationFrame(raf);
    resize.disconnect();
    seen.disconnect();
  };
}
