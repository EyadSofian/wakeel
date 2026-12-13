import { LazyMotion } from "motion/react";
import type { ReactNode } from "react";

/** One request for motion's features, however many scopes ask. */
let features: ReturnType<typeof loadFeatures> | undefined;
const loadFeatures = () => import("./motion-features").then((module) => module.motionFeatures);
const sharedFeatures = () => {
  features ??= loadFeatures();
  return features;
};

/**
 * Where motion's features load (ADR-102 §2). Each component that animates wraps its animated part
 * in a scope and uses `m` elements; the animation code is then fetched the first time something
 * that animates mounts, not on every app's first screen. Until it arrives (a few milliseconds, once
 * per page) an `m` element shows its initial state, then animates as usual.
 *
 * A `motion.div` would pull the whole library back into whatever chunk imports it: Biome refuses
 * the `motion` import in app code, and `strict` makes one throw in development.
 */
export function MotionScope({ children }: { children: ReactNode }) {
  return (
    <LazyMotion features={sharedFeatures} strict>
      {children}
    </LazyMotion>
  );
}
