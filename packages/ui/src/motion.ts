/**
 * Motion tokens (design system §2.6). The only place animation values are written; components read
 * them through `motionTokens()` (and, from task 0.8, the `useMotionTokens()` hook), never numbers.
 *
 * Units follow Motion (`motion/react`): durations and stagger in seconds, springs by
 * `visualDuration` in seconds and `bounce`.
 */

export const duration = {
  /** 80 ms: colour and opacity on hover or press. */
  instant: 0.08,
  /** 120 ms: tooltips, menu open, focus ring. */
  fast: 0.12,
  /** 160 ms: popovers, tab indicator, card insert. */
  base: 0.16,
  /** 200 ms: panels, inspector content swap. */
  slow: 0.2,
  /** 240 ms: dialogs, node add and remove. */
  slower: 0.24,
} as const;

export interface SpringToken {
  readonly type: "spring";
  readonly visualDuration: number;
  readonly bounce: number;
}

export const spring = {
  /** Small things that follow the pointer: reorder, toggle, port snap. */
  snappy: { type: "spring", visualDuration: 0.12, bounce: 0 },
  /** Layout changes: node height, panel width, list reflow. */
  smooth: { type: "spring", visualDuration: 0.18, bounce: 0.06 },
  /** Entrances that travel: node add, dialog, palette. */
  gentle: { type: "spring", visualDuration: 0.24, bounce: 0.1 },
} as const satisfies Record<string, SpringToken>;

/** A cubic-bezier curve as Motion takes it. */
export type CubicBezier = [number, number, number, number];

export const ease: { readonly out: CubicBezier } = {
  /** Opacity and colour (non-spring). */
  out: [0.2, 0, 0, 1],
};

export const stagger = {
  /** Trace steps, emulator message groups: 24 ms per item, at most 8 items. */
  list: { each: 0.024, maxItems: 8 },
  /**
   * A form arriving: 110 ms per group.
   *
   * Far slower than a list, on purpose, and slower than it first was. At 24 ms four fields land
   * almost together and read as one block twitching; at 60 ms they were still hurrying. At this
   * step each group is plainly its own arrival, and four of them take about half a second, which
   * is a screen settling rather than an effect being performed.
   */
  form: { each: 0.11, maxItems: 8 },
  /**
   * ADR-086: the agent's cards arriving on Build, one after another, so the builder watches the
   * agent assemble rather than a picture appearing. Slower than a list so each card is its own
   * arrival; a dozen take under a second, and cards after the twelfth arrive with it.
   */
  build: { each: 0.07, maxItems: 12 },
} as const;

/**
 * ADR-086 Build motion. `drawer` is the inspector sliding in from the end edge: it travels its own
 * width, so it is slower than a panel and does not bounce. `screen` is how far a screen's content
 * rises as it enters; `card` how far a card the Architect just added rises (ADR-082 `liquid.rise`).
 * `settle` is the CSS curve for those rises: a small overshoot, the CSS stand-in for the
 * expressive spring. Mirrored in tokens.css (a test checks).
 */
export const build = {
  drawer: { type: "spring", visualDuration: 0.28, bounce: 0 },
  screen: { rise: 10 },
  settle: [0.34, 1.3, 0.64, 1] as CubicBezier,
} as const;

/**
 * The emulator's typing indicator (§5.3): three dots looping opacity every 1.2 s, shown only if
 * nothing has arrived 300 ms after the turn starts. The one looping animation allowed (§2.6).
 */
export const typing = { loop: 1.2, appearAfter: 0.3 } as const;

/**
 * The auth hero prompt: a line of text typed, held, deleted, and replaced by the next one.
 *
 * Seconds per character rather than a total, so a long prompt and a short one are typed at the
 * same speed instead of a long one racing. Deleting is faster than typing because that is how it
 * reads as a correction rather than a second message. It is a looping animation, which §2.6
 * otherwise rules out, and it is allowed here for the same reason the typing indicator is: it is
 * the content, not decoration on top of it. With reduced motion the whole thing is replaced by
 * one static line -- see HeroPrompt.
 */
export const typewriter = {
  perCharacter: 0.055,
  perDeletion: 0.03,
  hold: 1.8,
  betweenLines: 0.4,
  /** The caret blink. Fed to CSS as a custom property so no timing is written in a stylesheet. */
  caretBlink: 1.1,
} as const;

/**
 * ADR-091: streamed reply text. The reply is revealed at the pace the model writes it, so it reads
 * as one flow rather than jumps each time a delta lands. `maxLag` is how far the shown text trails
 * what has arrived: a burst is spread over this long, a shorter stall is covered by the flow slowing,
 * and the rest is shown this long after the stream ends. `wordMax` is the longest unfinished Arabic
 * word held back until it is complete (its letters change shape as the next one joins); a longer
 * run (a URL, a code) is shown a grapheme at a time. With reduced motion text shows as it arrives.
 */
export const stream = { maxLag: duration.slower, wordMax: 24 } as const;

/** Scale a thing starts from when it grows in (§5.1 node add, §5.15 command palette). */
export const scale = {
  /** Node add: 0.96 → 1. */
  node: 0.96,
  /** Command palette: 0.98 → 1. */
  palette: 0.98,
} as const;

/**
 * A panel that slides in from an edge of the screen travels its own size: the code drawer rises
 * from below the canvas (§5.2). Everything else enters with `travel`.
 */
export const fromEdge = "100%" as const;

/** Enter travels 4–8 px from where the thing came from; exit is a fade at 0.75× the enter time. */
export const travel = { min: 4, max: 8 } as const;
export const EXIT_DURATION_FACTOR = 0.75;

/**
 * ADR-033 interaction motion. `press` and `lift` are mirrored in tokens.css for CSS transitions (a
 * test checks); `pop` is where dialogs and the palette scale in from; `tilt` is the most a bot tile
 * leans toward the pointer; `run` is the flowing dash on the transitions a test followed.
 */
export const press = { scale: 0.97 } as const;
export const lift = { y: -2 } as const;
export const pop = { scale: 0.96 } as const;
export const tilt = { max: 8 } as const;
export const run = { loop: 1.2, sweep: 1.2 } as const;

/**
 * ADR-100: the channel marks along the foot of the sign-in brand panel pass in a seamless loop.
 * `loop` is the seconds one copy of the row takes to slide its own width: slow enough to read each
 * name as it passes (about 30 px a second on a 1440 px screen), never fast enough to pull the eye
 * off the form. A loop, so §2.6's exception is in ADR-100; reduced motion stops it. Mirrored in
 * tokens.css as `--auth-marquee-loop` (a test checks).
 */
export const marquee = { loop: 32 } as const;

/**
 * Trace playback (§5.3 motion table): a finished turn replays in `total` seconds at 1×, its steps
 * spaced by their real durations; `speeds` are the choices the controls cycle through.
 */
export const playback = { total: 4, speeds: [0.5, 1, 2] } as const;

/**
 * ADR-098: the theme button's two icons trade places. The outgoing one turns `turn` degrees away
 * and shrinks to `scale` as it fades; the incoming one turns in from the other side. Mirrored in
 * tokens.css (a test checks); with reduced motion only the opacity changes.
 */
export const swap = { turn: 90, scale: 0.5 } as const;

/** The bounce ceiling: nothing overshoots visibly. */
export const MAX_BOUNCE = 0.1;

/**
 * ADR-082 motion modes (after IBM Carbon). `productive` is the work itself (hover, press, swaps);
 * `expressive` is kept for moments that matter: a build step opening, files arriving, a list
 * cascading in. Mirrored in tokens.css for CSS (a test checks).
 */
export const liquid = {
  productive: { type: "spring", visualDuration: 0.18, bounce: 0 },
  expressive: { type: "spring", visualDuration: 0.5, bounce: 0.16 },
  /** Seconds between items of a cascading list, and the most items that wait their turn. */
  cascade: { each: 0.04, maxItems: 10 },
  /** Pixels a card or list item rises as it arrives. */
  rise: 14,
} as const satisfies {
  productive: SpringToken;
  expressive: SpringToken;
  cascade: { each: number; maxItems: number };
  rise: number;
};

/** ADR-082's ceiling for expressive springs: a small, visible settle, never a wobble. */
export const MAX_EXPRESSIVE_BOUNCE = 0.2;

export interface Transition {
  readonly duration?: number;
  readonly ease?: CubicBezier;
  readonly type?: "spring" | "tween";
  readonly visualDuration?: number;
  readonly bounce?: number;
}

export interface MotionTokens {
  readonly reduced: boolean;
  readonly duration: typeof duration;
  /** Springs, or an 80 ms opacity tween in place of each when motion is reduced. */
  readonly spring: Record<keyof typeof spring, Transition>;
  readonly ease: typeof ease;
  readonly stagger: { readonly list: { readonly each: number; readonly maxItems: number } };
  /** Typing dots; `loop` is null when motion is reduced (static "Typing…"). */
  readonly typing: { readonly loop: number | null; readonly appearAfter: number };
  /** Pixels an entrance travels; 0 when motion is reduced. */
  readonly travel: number;
  /** Pan inertia after a flick (§5.1); off when motion is reduced. */
  readonly panInertia: boolean;
  /** Scale an entering dialog or palette starts from (ADR-033); 1 when motion is reduced. */
  readonly popScale: number;
  /** Degrees a tile may tilt toward the pointer (ADR-033); 0 when motion is reduced. */
  readonly tiltMax: number;
  /** ADR-082 modes; with reduced motion both are the 80 ms tween and nothing rises or cascades. */
  readonly liquid: {
    readonly productive: Transition;
    readonly expressive: Transition;
    readonly cascade: number;
    readonly maxItems: number;
    readonly rise: number;
  };
}

const reducedTransition: Transition = { type: "tween", duration: duration.instant, ease: ease.out };

/**
 * The token set for the user's motion preference. With `prefers-reduced-motion: reduce`, every spring
 * and travel becomes an 80 ms opacity change, list stagger stops and pan inertia is off (§2.6).
 */
export function motionTokens(reduced: boolean): MotionTokens {
  if (!reduced) {
    return {
      reduced,
      duration,
      spring,
      ease,
      stagger,
      typing,
      travel: travel.max,
      panInertia: true,
      popScale: pop.scale,
      tiltMax: tilt.max,
      liquid: {
        productive: liquid.productive,
        expressive: liquid.expressive,
        cascade: liquid.cascade.each,
        maxItems: liquid.cascade.maxItems,
        rise: liquid.rise,
      },
    };
  }
  return {
    reduced,
    duration,
    spring: { snappy: reducedTransition, smooth: reducedTransition, gentle: reducedTransition },
    ease,
    stagger: { list: { each: 0, maxItems: stagger.list.maxItems } },
    typing: { loop: null, appearAfter: typing.appearAfter },
    travel: 0,
    panInertia: false,
    popScale: 1,
    tiltMax: 0,
    liquid: {
      productive: reducedTransition,
      expressive: reducedTransition,
      cascade: 0,
      maxItems: liquid.cascade.maxItems,
      rise: 0,
    },
  };
}

/** Exit transition for an entrance of `enter` seconds: fade only, 0.75× as long. */
export const exitDuration = (enter: number) => enter * EXIT_DURATION_FACTOR;

/**
 * Per-value transition for an entrance (§2.6): travel (`y`/`x`) on `spring`, opacity on `ease.out`
 * over the matching duration, since opacity and colour never use springs. With reduced motion both
 * are the 80 ms opacity tween. Pass as Motion's `transition` prop or inside `animate`.
 */
export function enterTransition(
  tokens: MotionTokens,
  kind: "gentle" | "smooth" | "snappy" = "gentle",
): { y: Transition; x: Transition; opacity: Transition } {
  const travel = tokens.spring[kind];
  const fade: Transition = tokens.reduced
    ? { type: "tween", duration: duration.instant, ease: ease.out }
    : { type: "tween", duration: FADE_DURATION[kind], ease: ease.out };
  return { y: travel, x: travel, opacity: fade };
}

const FADE_DURATION = { gentle: duration.slower, smooth: duration.slow, snappy: duration.fast } as const;

/** Exit (§2.6): fade only, 0.75× the entrance time; 80 ms when motion is reduced. */
export function exitTransition(tokens: MotionTokens, kind: "gentle" | "smooth" | "snappy" = "gentle"): Transition {
  return {
    type: "tween",
    duration: tokens.reduced ? duration.instant : exitDuration(FADE_DURATION[kind]),
    ease: ease.out,
  };
}
