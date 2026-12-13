import { domMax } from "motion/react";

/**
 * motion's animation, gesture and layout features (ADR-102 §2), in a module of their own so
 * `MotionRoot` can fetch them after the first render instead of shipping them on the first screen.
 * `domMax` rather than `domAnimation` because the transcript and the knowledge lists animate layout.
 */
export const motionFeatures = domMax;
