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
 * Hero pendulum. A damped pendulum integrated with fixed sub-steps so it behaves the same at any
 * frame rate. Angles in radians, time in seconds.
 */
export const pendulum = {
  /** Natural period of the swing. */
  period: 1.9,
  /** Linear damping per second; amplitude halves in about 2.5 s. */
  damping: 0.55,
  /** Integration step and the longest frame gap simulated (a hidden tab does not jump). */
  subStep: 1 / 240,
  maxFrame: 1 / 30,
  /** The rope never passes this angle either side of vertical (78°). */
  maxAngle: 1.36,
  /** How far past the clear angle the rope may swing, so the mark stays near the screen. */
  swingBeyondClear: 0.26,
  /** Fastest release, so a flick cannot spin the mark. */
  maxReleaseVelocity: 9,
  /** Pointer samples used to measure release velocity. */
  velocityWindow: 0.1,
  /** Idle sway: a small resonant push once nobody has touched the mark for a while. */
  idleAmplitude: 0.035,
  idleAfter: 4,
  /** Margin past the text box before a side counts as clear (about 3°). */
  clearMargin: 0.05,
  /** A partly wiped phrase is finished or undone once the swing stays this calm for this long. */
  settleAngleFactor: 0.4,
  settleAfter: 0.7,
  /** Speed of the edge when a partial wipe finishes or retracts on its own (radians per second). */
  settleSpeed: 2.2,
  /** Shortest time between two phrase changes. */
  cooldown: 0.45,
  /** Scripted "Next message" swing: out to the clear side, across, then home. */
  script: { out: 0.45, across: 0.7, home: 0.6, overshoot: 0.1 },
} as const;
