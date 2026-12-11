import { typewriter } from "@wakeel/ui/motion";
import { useReducedMotion } from "motion/react";
import { type CSSProperties, useEffect, useMemo, useState } from "react";
import { type MessageKey, useT } from "../../i18n";

/**
 * The prompt box on the brand panel: a question being typed, held, deleted, and replaced.
 *
 * It says what the product is in the one form nobody has to read a sentence to understand — the
 * thing you would actually type at an agent. It sits above the hero heading rather than below it,
 * so the first thing on the panel is the product rather than a claim about it.
 *
 * Three rules it keeps:
 *
 *  - **Reduced motion gets no animation at all.** Not a slower one: the first prompt is rendered
 *    whole, once, and nothing moves. A looping animation is exactly what someone who asked for
 *    reduced motion is asking not to have (design system §2.6).
 *  - **Every cadence value comes from `motion.ts`.** None of the numbers below are written here.
 *  - **It is decorative, and marked so.** The text changes continuously, which a screen reader
 *    would otherwise announce over and over, so the box is `aria-hidden` and the panel's real
 *    heading carries the meaning.
 */

/** The prompts, in order. Real questions, because the box is a claim about what the product does. */
const PROMPT_KEYS: readonly MessageKey[] = ["auth.hero.prompt1", "auth.hero.prompt2", "auth.hero.prompt3"] as const;

type Phase = "typing" | "holding" | "deleting";

export function HeroPrompt() {
  const t = useT();
  const reduced = useReducedMotion() === true;
  // Memoised so the effect below can depend on it honestly: rebuilt only when the locale changes,
  // rather than on every render, which would restart the typing on each character.
  const prompts = useMemo(() => PROMPT_KEYS.map((key) => t(key)), [t]);

  const [index, setIndex] = useState(0);
  const [shown, setShown] = useState(reduced ? (prompts[0] ?? "") : "");
  const [phase, setPhase] = useState<Phase>("typing");

  useEffect(() => {
    if (reduced) return;
    const full = prompts[index] ?? "";

    if (phase === "typing") {
      if (shown.length === full.length) {
        const timer = setTimeout(() => setPhase("holding"), typewriter.hold * 1000);
        return () => clearTimeout(timer);
      }
      const timer = setTimeout(() => setShown(full.slice(0, shown.length + 1)), typewriter.perCharacter * 1000);
      return () => clearTimeout(timer);
    }

    if (phase === "holding") {
      setPhase("deleting");
      return;
    }

    if (shown.length === 0) {
      const timer = setTimeout(() => {
        setIndex((i) => (i + 1) % prompts.length);
        setPhase("typing");
      }, typewriter.betweenLines * 1000);
      return () => clearTimeout(timer);
    }
    const timer = setTimeout(() => setShown(full.slice(0, shown.length - 1)), typewriter.perDeletion * 1000);
    return () => clearTimeout(timer);
  }, [shown, phase, index, reduced, prompts]);

  return (
    <div className="wk-auth-prompt" aria-hidden="true">
      <span className="wk-auth-prompt-text" dir="auto">
        {shown}
        {reduced ? null : (
          // The only inline style here is a timing custom property taken straight from the motion
          // tokens; the stylesheet must not carry a duration of its own (design system §2).
          <span
            className="wk-auth-prompt-caret"
            style={{ "--wk-auth-caret-blink": `${typewriter.caretBlink}s` } as CSSProperties}
          />
        )}
      </span>
      {/* The send affordance, drawn not wired: this is a picture of the product, not the product. */}
      <span className="wk-auth-prompt-send">
        <svg viewBox="0 0 16 16" width="14" height="14" focusable="false" aria-hidden="true">
          <title>Send</title>
          <path
            d="M8 13V3M8 3L4 7M8 3l4 4"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </span>
    </div>
  );
}
