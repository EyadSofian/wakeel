import type { Option } from "@wakeel/contracts";
import { Check } from "lucide-react";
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
  picked,
}: {
  options: readonly Option[];
  onPick: ((option: Option) => void) | undefined;
  disabled?: boolean;
  /** `lg` for a phone: a comfortable tap target on the customer-facing chat page. */
  size?: "sm" | "lg";
  /** The value the user chose; that option stays marked once the others are history. */
  picked?: string | undefined;
}) {
  const tokens = useMotionTokens();
  const usable = !disabled && onPick !== undefined;
  return (
    <motion.div
      role="group"
      aria-label="Choices"
      className={`flex flex-wrap gap-2 ${size === "lg" ? "w-full" : "max-w-4/5"}`}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: tokens.reduced ? tokens.duration.instant : tokens.duration.fast, ease: tokens.ease.out }}
    >
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          disabled={!usable}
          aria-pressed={picked === undefined ? undefined : picked === o.value}
          onClick={() => onPick?.(o)}
          className={`inline-flex items-center gap-2 rounded-full ${
            picked === o.value ? "disabled:border-accent disabled:bg-accent disabled:text-on-accent" : ""
          } border border-accent-border px-5 font-medium text-accent-text transition-colors focus-visible:outline-2 focus-visible:outline-accent disabled:border-hairline disabled:text-tertiary ${
            size === "lg"
              ? "h-control-lg bg-accent-subtle text-body wk-press hover:border-accent hover:bg-surface disabled:bg-surface"
              : "h-control-sm bg-surface text-small hover:bg-accent-subtle disabled:hover:bg-surface"
          }`}
        >
          {picked === o.value ? (
            <Check className="size-icon-sm shrink-0" strokeWidth={2.25} aria-hidden="true" />
          ) : null}
          <span dir="auto">{o.label}</span>
        </button>
      ))}
    </motion.div>
  );
}
