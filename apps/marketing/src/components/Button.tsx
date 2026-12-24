import { animate } from "motion";
import { type ReactNode, useEffect, useRef } from "react";
import { labelSwap } from "../motion";
import "./button.css";

type Variant = "primary" | "secondary" | "ink" | "quiet";

interface Common {
  variant?: Variant;
  size?: "default" | "large";
  /** Plain text: it is shown twice for the label swap, so it must not hold interactive content. */
  children: string;
  icon?: ReactNode;
  className?: string;
}

type LinkProps = Common & { href: string; onClick?: never; type?: never; ariaLabel?: string };
type ActionProps = Common & {
  href?: never;
  onClick: () => void;
  type?: "button" | "submit";
  ariaLabel?: string;
  /** While its action is under way: the button cannot be pressed again. */
  busy?: boolean;
};

const reduceMotion = () =>
  typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * The label row slides out while its copy slides in on hover or keyboard focus, and the background
 * presses to 0.98; the pose holds until both hover and focus are gone (owner brief §5). Motion is the
 * only controller of these two transforms. Reduced motion: no movement.
 */
function useLabelSwap() {
  const root = useRef<HTMLElement | null>(null);
  const stack = useRef<HTMLSpanElement>(null);
  const bg = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const el = root.current;
    const s = stack.current;
    const b = bg.current;
    if (!el || !s || !b) return;
    let hovered = false;
    let focused = false;
    let active = false;
    const sync = () => {
      const next = hovered || focused;
      if (next === active) return;
      active = next;
      if (reduceMotion()) return;
      animate(s, { y: active ? "-100%" : "0%" }, labelSwap.spring);
      animate(b, { scale: active ? labelSwap.pressScale : 1 }, labelSwap.spring);
    };
    const enter = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      hovered = true;
      sync();
    };
    const leave = () => {
      hovered = false;
      sync();
    };
    const focus = () => {
      focused = el.matches(":focus-visible");
      sync();
    };
    const blur = () => {
      focused = false;
      sync();
    };
    el.addEventListener("pointerenter", enter);
    el.addEventListener("pointerleave", leave);
    el.addEventListener("focus", focus);
    el.addEventListener("blur", blur);
    return () => {
      el.removeEventListener("pointerenter", enter);
      el.removeEventListener("pointerleave", leave);
      el.removeEventListener("focus", focus);
      el.removeEventListener("blur", blur);
      // Back to rest so a remount starts clean.
      s.style.transform = "";
      b.style.transform = "";
    };
  }, []);

  return { root, stack, bg };
}

export function Button(props: LinkProps | ActionProps) {
  const { variant = "primary", size = "default", children, icon, className = "", ariaLabel } = props;
  const { root, stack, bg } = useLabelSwap();
  const cls = `mk-btn mk-btn--${variant} mk-btn--${size} ${className}`.trim();
  const inner = (
    <>
      <span ref={bg} className="mk-btn__bg" aria-hidden="true" />
      <span className="mk-btn__window">
        <span ref={stack} className="mk-btn__stack">
          <span className="mk-btn__label">
            {children}
            {icon}
          </span>
          <span className="mk-btn__label mk-btn__label--copy" aria-hidden="true">
            {children}
            {icon}
          </span>
        </span>
      </span>
    </>
  );
  if (props.href !== undefined) {
    const external = /^(https?:|mailto:)/.test(props.href);
    return (
      <a
        ref={(n) => {
          root.current = n;
        }}
        className={cls}
        href={props.href}
        aria-label={ariaLabel}
        {...(external && props.href.startsWith("http") ? { rel: "noopener noreferrer", target: "_blank" } : {})}
      >
        {inner}
      </a>
    );
  }
  return (
    <button
      ref={(n) => {
        root.current = n;
      }}
      className={cls}
      type={props.type ?? "button"}
      onClick={props.onClick}
      aria-label={ariaLabel}
      disabled={props.busy}
      aria-busy={props.busy ? true : undefined}
    >
      {inner}
    </button>
  );
}
