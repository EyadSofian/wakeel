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

/** Product overview tour: how long each tab shows before the next while the tour plays. */
export const tour = { interval: 6.5 } as const;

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
