import { m } from "motion/react";
import { MotionScope } from "../MotionScope";
import { useMotionTokens } from "../use-motion-tokens";

/**
 * Three dots while a turn runs (§5.3): they appear only if nothing has arrived 300 ms after the turn
 * starts, then loop opacity every 1.2 s — the one looping animation the design system allows. With
 * reduced motion it is the static text "Typing…".
 *
 * `words`, when given, are shown beside the dots: what the bot is doing (ADR-067), such as
 * "Thinking…" or "Looking it up…". They change in place without animation.
 */
export function TypingIndicator({ label = "Typing…", words }: { label?: string; words?: string }) {
  const tokens = useMotionTokens();
  const loop = tokens.typing.loop;
  return (
    <MotionScope>
      <m.div
        role="status"
        aria-label={words ?? label}
        className="flex h-control items-center self-start rounded-lg border border-hairline bg-surface px-5"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{
          delay: tokens.typing.appearAfter,
          duration: tokens.reduced ? tokens.duration.instant : tokens.duration.fast,
          ease: tokens.ease.out,
        }}
      >
        {loop === null ? (
          <span className="text-small text-secondary">{words ?? label}</span>
        ) : (
          <span aria-hidden="true" className="flex items-center gap-3">
            <Dots loop={loop} ease={tokens.ease.out} />
            {words ? <span className="text-small text-secondary">{words}</span> : null}
          </span>
        )}
      </m.div>
    </MotionScope>
  );
}

function Dots({ loop, ease }: { loop: number; ease: ReturnType<typeof useMotionTokens>["ease"]["out"] }) {
  return (
    <MotionScope>
      <span className="flex items-center gap-2">
        {[0, 1, 2].map((i) => (
          <m.span
            key={i}
            className="size-status-dot rounded-full bg-tertiary"
            animate={{ opacity: [0.3, 1, 0.3] }}
            transition={{
              duration: loop,
              repeat: Number.POSITIVE_INFINITY,
              ease,
              delay: (i * loop) / 6,
            }}
          />
        ))}
      </span>
    </MotionScope>
  );
}
