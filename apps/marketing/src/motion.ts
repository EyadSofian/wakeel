/**
 * Marketing motion values (ADR-076). The only file in apps/marketing that writes animation numbers;
 * components import from here. Studio motion rules (design system §2.6) are unchanged; the two
 * exceptions below are scoped to the pricing section and the hero.
 *
 * Units follow Motion: seconds, and springs by `duration` + `bounce`.
 */

/** Pricing page turn (owner brief §5): spring 0.8 s, bounce 0.2. Exceeds the Studio's bounce ≤ 0.10. */
export const pageTurn = {
  spring: { type: "spring", duration: 0.8, bounce: 0.2 },
  /** Perspective of the turning leaf, in px. */
  perspective: 2000,
  /** Width from which the page turns; below it the plans swap instantly. */
  minWidth: 810,
  /** Delay between one plan's leaf and the next, so they turn like pages, in seconds. */
  cascade: 0.09,
} as const;

/** Below the page-turn width, or with reduced motion: jump straight to the end state. */
export const instant = { duration: 0 } as const;

/** Billing switch indicator: the same spring as the page so the two arrive together. */
export const indicator = { spring: pageTurn.spring } as const;

/** Button label swap (owner brief §5): spring 0.5 s, bounce 0.3; background presses to 0.98. */
export const labelSwap = {
  spring: { type: "spring", duration: 0.5, bounce: 0.3 },
  pressScale: 0.98,
} as const;

/** Header menus and the mobile drawer. */
export const menu = { open: 0.16, close: 0.12, hoverOpen: 0.08, hoverClose: 0.18 } as const;

/**
 * The price book (owner, 2026-12-11): a leaf turns like paper, slower and softer than a card flip;
 * several leaves turned at once follow each other; the book slides to centre itself when it opens
 * or closes. `swipe` is the pointer travel, in px, that counts as a page turn.
 */
export const book = {
  turn: { type: "spring", duration: 0.9, bounce: 0.12 },
  cascade: 0.12,
  slide: { type: "spring", duration: 0.7, bounce: 0 },
  swipe: 40,
} as const;

/**
 * Scroll reveal (owner, 2026-12-12: "the animation is there but weak"). Blocks below the fold rise
 * into place as they enter the window, one after another. Content already on screen at load never
 * moves, and reduced motion skips it entirely, so nothing is ever hidden from a reader without JS.
 */
export const reveal = {
  /** Distance a block rises, in px. */
  rise: 28,
  spring: { type: "spring", duration: 0.8, bounce: 0 },
  /** Delay between siblings, in seconds. */
  stagger: 0.07,
  /** Most siblings that wait their turn; later ones arrive with the last. */
  maxSteps: 6,
  /** How much of a block must be visible before it starts. */
  amount: 0.15,
  /** Blocks entering within this many ms of each other count as one burst and stagger. */
  burstWindow: 120,
} as const;

/**
 * Price change on the billing switch: the figures turn like the edge of a page, one plan after the
 * next, keeping the price book's page-turn feel on the plan sheet.
 */
export const priceTurn = {
  out: { duration: 0.16, ease: [0.4, 0, 1, 1] },
  in: { type: "spring", duration: 0.55, bounce: 0.18 },
  cascade: 0.06,
  /** Angle the figure turns through, in degrees. */
  angle: 75,
} as const;

/** The plan sheet's columns rise in together the first time the sheet enters the window. */
export const sheetIn = {
  rise: 40,
  spring: { type: "spring", duration: 0.9, bounce: 0.08 },
  stagger: 0.09,
} as const;

/**
 * Home page scenes (owner, 2026-12-24: "the same theme and motion as ClickUp's landing, as our own").
 * Everything below drives original scenes; the pages they appear on read no other numbers.
 */

/**
 * The hero film. Seconds inside each shot. A camera key is [time, x, y, tilt back, turn, roll, scale]:
 * px of the film's own 1200-wide frame and degrees. The Arabic edition mirrors x, turn and roll.
 */
export type CameraKey = readonly [number, number, number, number, number, number, number];
export const film = {
  /** The frame's own width, in px, that the camera keys are written for. */
  width: 1200,
  /** A landing card: fall height (z), rise (y) in px, and how long it takes to settle. */
  land: { z: 190, y: 46, settle: 0.62, fade: 0.16 },
  /** The coloured light that runs along a card's edge as it lands. */
  sweep: 1.15,
  /** Rows changing places. */
  swap: { time: 0.8, lift: 38, stagger: 0.07 },
  /** Cross-fade between two shots, and how early the next one is painted. */
  cut: 0.26,
  warm: 0.7,
  /** What the agent did, in a label that springs out. */
  pop: { from: 0.55, time: 0.6 },
  shimmer: 1.5,
  /** The moving daylight: seconds for one pass. */
  light: 9,
  /** A thrown file: how long it flies, and how high it is above the page when it leaves the hand. */
  throw: { time: 0.85, z: 520 },
  shots: {
    drop: {
      length: 5,
      camera: [
        [0, 60, 40, 46, -9, 5, 0.84],
        [1.2, 10, 10, 38, -7, 4, 0.92],
        [4.3, -14, -14, 30, -5, 3, 1],
        [5, -30, -10, 20, -2, 1, 1.14],
      ],
      /** One throw per file: second, start x, start y (px), turn (degrees). */
      files: [
        [0.35, -620, -420, -38],
        [0.72, 640, -460, 34],
        [1.12, -560, 480, 42],
        [1.5, 660, 380, -30],
      ],
      busy: 2.35,
      learn: [2.45, 2.75, 3.05, 3.35],
      fill: 0.8,
    },
    ready: {
      length: 3.5,
      camera: [
        [0, -40, 90, 34, 10, -4, 0.84],
        [0.9, 0, 6, 26, 8, -3.5, 0.94],
        [3.5, 14, -18, 20, 5, -2.5, 0.99],
      ],
      card: 0.05,
      channels: [0.85, 1.2, 1.55, 1.9],
    },
    inbox: {
      length: 5.9,
      camera: [
        [0, 90, 130, 44, -13, -8, 0.86],
        [0.9, 62, 70, 40, -12, -7.5, 0.9],
        [3.3, 40, 40, 38, -11, -7, 0.92],
        [3.85, 262, 14, 32, -9, -6, 1.26],
        [5.9, 240, -8, 29, -8, -5.5, 1.29],
      ],
      rows: [0.35, 0.62, 0.89, 1.16],
      swap: 1.95,
      sorted: 2.8,
      busy: 4,
    },
    act: {
      length: 6.3,
      camera: [
        [0, 50, 90, 26, 9, -2, 0.96],
        [0.8, 20, 30, 21, 7, -2, 1],
        [1.45, 14, 16, 20, 6.5, -2, 1.01],
        [2.05, 6, -44, 18, 6, -1.7, 1.02],
        [6.3, -10, -62, 15, 4, -1, 1.04],
      ],
      message: 0.1,
      agent: 0.95,
      cards: [1.65, 2.4, 3.15],
      done: 4.15,
    },
    deal: {
      length: 4.4,
      camera: [
        [0, -20, 120, 42, -14, 7, 0.86],
        [0.9, 110, 40, 35, -12, 6, 1],
        [1.8, 124, 22, 32, -11, 5.5, 1.06],
        [2.6, -10, 8, 28, -9, 4.5, 1.09],
        [4.4, -40, -4, 24, -7, 3.6, 1.13],
      ],
      card: 0.55,
      move: 1.75,
      by: 2.7,
    },
    task: {
      length: 4,
      camera: [
        [0, 130, 130, 40, -10, -6, 0.86],
        [0.9, 90, 56, 34, -9, -5.5, 0.94],
        [4, 100, 10, 25, -7, -4, 1.08],
      ],
      rows: [0.15, 0.3, 0.45],
      card: 1.15,
      by: 2,
    },
  },
} as const;

/** The knotted rope: the scroll span that draws it, and how far (radians) and how fast each knot sways. */
export const tangle = { draw: [0, 0.55], sway: 0.045, speed: 0.7 } as const;

/** Headline words settle from muted to full ink as the heading enters. Seconds. */
export const headline = { word: { duration: 0.5, ease: [0.2, 0, 0, 1] }, stagger: 0.055 } as const;

/** Solution tabs: the panel's rows arrive one after another. */
export const tabs = { rise: 14, spring: { type: "spring", duration: 0.5, bounce: 0.08 }, stagger: 0.06 } as const;
