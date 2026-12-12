import { animate, inView } from "motion";
import { reveal } from "./motion";

/**
 * Site-wide scroll reveal: the blocks of every section below the fold rise into place as the
 * section enters the window, siblings one after another.
 *
 * Progressive by construction: the page is pre-rendered fully visible, and only blocks that are
 * below the fold when this runs are hidden first, so a reader without JavaScript, with reduced
 * motion, or already looking at a block never sees anything disappear. A block marked
 * `data-reveal-skip` runs its own entrance (the pricing sheet) and is left alone.
 */
export function startReveal(root: ParentNode = document): () => void {
  if (typeof window === "undefined") return () => {};
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return () => {};
  const stops: VoidFunction[] = [];
  const groups = root.querySelectorAll<HTMLElement>("main section .mk-container");
  for (const group of groups) {
    if (group.parentElement?.closest(".mk-container")) continue;
    const blocks = [...group.children].filter(
      (el): el is HTMLElement => el instanceof HTMLElement && !el.hasAttribute("data-reveal-skip"),
    );
    const below = blocks.filter((el) => el.getBoundingClientRect().top > window.innerHeight);
    if (below.length === 0) continue;
    for (const el of below) {
      el.style.opacity = "0";
      el.style.transform = `translateY(${reveal.rise}px)`;
    }
    // Blocks of one group that enter within the same moment follow each other.
    let burst = { at: 0, count: 0 };
    for (const el of below) {
      stops.push(
        inView(
          el,
          () => {
            const now = performance.now();
            burst =
              now - burst.at < reveal.burstWindow ? { at: burst.at, count: burst.count + 1 } : { at: now, count: 0 };
            const delay = Math.min(burst.count, reveal.maxSteps) * reveal.stagger;
            animate(el, { opacity: 1, y: [reveal.rise, 0] }, { ...reveal.spring, delay });
          },
          { amount: reveal.amount },
        ),
      );
    }
  }
  return () => {
    for (const s of stops) s();
  };
}
