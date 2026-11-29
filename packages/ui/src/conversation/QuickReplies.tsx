import type { Option } from "@wakeel/contracts";
import { motion } from "motion/react";
import { useMotionTokens } from "../use-motion-tokens";

/**
 * Choice buttons under a bot message (§5.3). They fade in (120 ms) after the text, and stay visible
 * but unusable once the conversation has moved on, so the transcript still shows what was offered.
 */
export function QuickReplies({
  options,
  onPick,
  disabled = false,
  size = "sm",
}: {
  options: readonly Option[];
  onPick: ((option: Option) => void) | undefined;
  disabled?: boolean;
  /** `lg` for a phone: a comfortable tap target on the customer-facing chat page. */
  size?: "sm" | "lg";
}) {
  const tokens = useMotionTokens();
  const usable = !disabled && onPick !== undefined;
  return (
    <motion.div
      role="group"
      aria-label="Choices"
      className="flex max-w-4/5 flex-wrap gap-2"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: tokens.reduced ? tokens.duration.instant : tokens.duration.fast, ease: tokens.ease.out }}
    >
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          disabled={!usable}
          onClick={() => onPick?.(o)}
          className={`inline-flex items-center rounded-full border border-accent-border bg-surface px-5 font-medium ${
            size === "lg" ? "h-control-lg text-body" : "h-control-sm text-small"
          } text-accent-text transition-colors hover:bg-accent-subtle focus-visible:outline-2 focus-visible:outline-accent disabled:border-hairline disabled:text-tertiary disabled:hover:bg-surface`}
        >
          <span dir="auto">{o.label}</span>
        </button>
      ))}
    </motion.div>
  );
}
