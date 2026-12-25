import * as RadixDialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { AnimatePresence, m } from "motion/react";
import type { ReactNode } from "react";
import { MotionScope } from "../MotionScope";
import { enterTransition, exitTransition, scale } from "../motion";
import { useMotionTokens } from "../use-motion-tokens";

/** Which way "towards the end edge" points in the page's direction: 1 in LTR, -1 in RTL. */
const endSign = () => (typeof document !== "undefined" && document.documentElement.dir === "rtl" ? -1 : 1);

/**
 * Sheet (design system §4, §5.16): a full-height panel over the screen from the end edge, docked to
 * the window edge (radius 0), over a scrim. Radix behaviour: focus trap, `Esc`, focus restored.
 * Enters with a short travel from the end side on `spring.smooth`; exits with a fade.
 * It has a layer of its own, above whatever sticks in the page and under a dialog opened from it.
 *
 * `from="bottom"` (ADR-143) is a phone's menu: as tall as what it holds, over the bottom edge, where
 * the thumb is. It rises instead of sliding in, and its first row (`lead`) stands for the header.
 */
export function Sheet({
  open,
  onOpenChange,
  title,
  description,
  onCloseAutoFocus,
  from = "end",
  lead,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  /** Call `preventDefault()` to keep focus where a choice in the sheet moved it. */
  onCloseAutoFocus?: (e: Event) => void;
  from?: "end" | "bottom";
  /** Drawn beside the close button in place of the title, which is then only read out. */
  lead?: ReactNode;
  children: ReactNode;
}) {
  const tokens = useMotionTokens();
  const bottom = from === "bottom";
  return (
    <MotionScope>
      <RadixDialog.Root open={open} onOpenChange={onOpenChange}>
        <AnimatePresence>
          {open ? (
            <RadixDialog.Portal forceMount>
              <RadixDialog.Overlay asChild forceMount>
                <m.div
                  className="fixed inset-0 z-40 bg-scrim"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1, transition: enterTransition(tokens, "smooth").opacity }}
                  exit={{ opacity: 0, transition: exitTransition(tokens, "smooth") }}
                />
              </RadixDialog.Overlay>
              <RadixDialog.Content
                asChild
                forceMount
                {...(description === undefined ? { "aria-describedby": undefined } : {})}
                {...(onCloseAutoFocus ? { onCloseAutoFocus } : {})}
              >
                <m.div
                  className={
                    bottom
                      ? "wk-sheet-bottom fixed inset-x-0 bottom-0 z-40 flex flex-col border-t border-hairline bg-surface shadow-modal"
                      : "fixed inset-y-0 end-0 z-40 flex w-inspector-max max-w-full flex-col border-s border-hairline bg-surface shadow-modal"
                  }
                  initial={bottom ? { opacity: 0, y: tokens.travel } : { opacity: 0, x: tokens.travel * endSign() }}
                  animate={{ opacity: 1, x: 0, y: 0, transition: enterTransition(tokens, "smooth") }}
                  exit={{ opacity: 0, transition: exitTransition(tokens, "smooth") }}
                >
                  <header
                    className={`flex min-h-topbar shrink-0 items-center gap-4 py-4 ${lead ? "px-6" : "border-b border-hairline pe-5 ps-7"}`}
                  >
                    {lead ? <div className="min-w-0 flex-1">{lead}</div> : null}
                    <div className={lead ? "sr-only" : "flex min-w-0 flex-1 flex-col"}>
                      <RadixDialog.Title className="truncate text-title text-primary">{title}</RadixDialog.Title>
                      {description ? (
                        <RadixDialog.Description className="truncate text-small text-secondary">
                          {description}
                        </RadixDialog.Description>
                      ) : null}
                    </div>
                    <RadixDialog.Close
                      aria-label="Close"
                      title="Close (Esc)"
                      className="flex size-control-sm items-center justify-center rounded-sm text-secondary transition-colors hover:bg-subtle hover:text-primary"
                    >
                      <X className="size-icon" strokeWidth={1.75} aria-hidden="true" />
                    </RadixDialog.Close>
                  </header>
                  <div className="min-h-0 flex-1 overflow-auto">{children}</div>
                </m.div>
              </RadixDialog.Content>
            </RadixDialog.Portal>
          ) : null}
        </AnimatePresence>
      </RadixDialog.Root>
    </MotionScope>
  );
}

/**
 * The frame of the command palette (design system §5.15): 640 wide, its top at 20% of the
 * viewport, `--radius-xl`, `--shadow-modal`. Opens on `spring.gentle` (scale 0.98 → 1 and fade),
 * closes in 120 ms. `onCloseAutoFocus` lets the palette keep focus where an action put it.
 */
export function PaletteFrame({
  open,
  onOpenChange,
  label,
  onCloseAutoFocus,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  label: string;
  onCloseAutoFocus?: (e: Event) => void;
  children: ReactNode;
}) {
  const tokens = useMotionTokens();
  const close = { type: "tween", duration: tokens.duration.fast, ease: tokens.ease.out } as const;
  return (
    <MotionScope>
      <RadixDialog.Root open={open} onOpenChange={onOpenChange}>
        <AnimatePresence>
          {open ? (
            <RadixDialog.Portal forceMount>
              <RadixDialog.Overlay asChild forceMount>
                <m.div
                  className="fixed inset-0 z-50 bg-scrim"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1, transition: enterTransition(tokens).opacity }}
                  exit={{ opacity: 0, transition: close }}
                />
              </RadixDialog.Overlay>
              <div className="pointer-events-none fixed inset-0 z-50 flex items-start justify-center px-6 pt-palette-top">
                <RadixDialog.Content
                  asChild
                  forceMount
                  aria-describedby={undefined}
                  {...(onCloseAutoFocus ? { onCloseAutoFocus } : {})}
                >
                  <m.div
                    className="pointer-events-auto flex max-h-picker-height w-palette max-w-full flex-col overflow-hidden rounded-xl border border-hairline bg-surface shadow-modal"
                    initial={{ opacity: 0, scale: tokens.reduced ? 1 : scale.palette }}
                    animate={{
                      opacity: 1,
                      scale: 1,
                      transition: { scale: tokens.spring.gentle, opacity: enterTransition(tokens).opacity },
                    }}
                    exit={{ opacity: 0, transition: close }}
                  >
                    <RadixDialog.Title className="sr-only">{label}</RadixDialog.Title>
                    {children}
                  </m.div>
                </RadixDialog.Content>
              </div>
            </RadixDialog.Portal>
          ) : null}
        </AnimatePresence>
      </RadixDialog.Root>
    </MotionScope>
  );
}
