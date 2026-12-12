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
