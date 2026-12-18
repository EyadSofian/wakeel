import * as RadixDialog from "@radix-ui/react-dialog";
import { AnimatePresence, m } from "motion/react";
import type { ReactNode } from "react";
import { MotionScope } from "../MotionScope";
import { enterTransition, exitTransition } from "../motion";
import { useMotionTokens } from "../use-motion-tokens";

/**
 * Dialog (design system §4, §2.4–2.6): Radix behaviour (focus trap, Escape, focus restored to the
 * trigger), our look: the strong glass surface and a lightly blurred scrim (ADR-033). Enters with
 * `spring.gentle`, a short rise and a small scale-up; exits with a fade.
 */
export interface DialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  children: ReactNode;
  /** Buttons on the end side: the cancel action first, the primary action last. */
  footer: ReactNode;
  /** `wide` for a catalogue of cards (ADR-086 Add component); forms keep the default width. */
  size?: "default" | "wide";
  /** Keeps actions visible when the content is longer than the viewport. */
  scrollBody?: boolean;
  solidSurface?: boolean;
  onCloseAutoFocus?: (event: Event) => void;
}

export function Dialog({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
  size = "default",
  scrollBody = false,
  solidSurface = false,
  onCloseAutoFocus,
}: DialogProps) {
  const tokens = useMotionTokens();
  return (
    <MotionScope>
      <RadixDialog.Root open={open} onOpenChange={onOpenChange}>
        <AnimatePresence>
          {open ? (
            <RadixDialog.Portal forceMount>
              <RadixDialog.Overlay asChild forceMount>
                <m.div
                  className={`fixed inset-0 z-50 bg-scrim ${solidSurface ? "" : "wk-scrim-blur"}`}
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1, transition: enterTransition(tokens).opacity }}
                  exit={{ opacity: 0, transition: exitTransition(tokens) }}
                />
              </RadixDialog.Overlay>
              <div
                className={`pointer-events-none fixed inset-0 z-50 flex items-start justify-center pt-12 ${scrollBody ? "pb-6" : ""}`}
              >
                <RadixDialog.Content asChild forceMount {...(onCloseAutoFocus ? { onCloseAutoFocus } : {})}>
                  <m.div
                    className={`pointer-events-auto flex ${size === "wide" ? "w-dialog-wide" : "w-inspector-max"} max-w-full flex-col rounded-xl border border-hairline bg-surface ${solidSurface ? "" : "wk-glass-strong"} ${scrollBody ? "max-h-full" : ""}`}
                    initial={{ opacity: 0, y: tokens.travel, scale: tokens.popScale }}
                    animate={{
                      opacity: 1,
                      y: 0,
                      scale: 1,
                      transition: { ...enterTransition(tokens), scale: tokens.spring.gentle },
                    }}
                    exit={{ opacity: 0, transition: exitTransition(tokens) }}
                    {...(description === undefined ? { "aria-describedby": undefined } : {})}
                  >
                    <div className="flex flex-col gap-2 px-8 pt-8">
                      <RadixDialog.Title className="text-title text-primary">{title}</RadixDialog.Title>
                      {description ? (
                        <RadixDialog.Description className="text-body text-secondary">
                          {description}
                        </RadixDialog.Description>
                      ) : null}
                    </div>
                    <div className={`flex flex-col gap-6 px-8 py-7 ${scrollBody ? "min-h-0 overflow-y-auto" : ""}`}>
                      {children}
                    </div>
                    <div className="flex shrink-0 justify-end gap-4 rounded-b-xl border-t border-hairline bg-subtle px-8 py-6">
                      {footer}
                    </div>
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
