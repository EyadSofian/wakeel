import { useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import type { AuthNotice } from "../../router";

/**
 * Open-redirect guard (ADR-066 WP6). The `?redirect=` parameter on the auth routes is attacker
 * controllable — it arrives in a link — so it is never navigated to without passing this first.
 *
 * Only a same-origin absolute path is allowed. Everything else falls back to `/`, which is safe
 * and still lands a real user somewhere sensible.
 */
export function safeRedirect(value: string | undefined): string {
  if (value === undefined || value === "") return "/";
  // A control character or whitespace can be stripped by the browser after our check and change
  // what the string means, so reject rather than try to sanitise.
  // biome-ignore lint/suspicious/noControlCharactersInRegex: rejecting them is the point.
  if (/[\u0000- \u007f]/.test(value)) return "/";
  // Must be a path, not a URL with a scheme or an authority.
  if (!value.startsWith("/")) return "/";
  // "//host" and "/\host" are both read as protocol-relative URLs by browsers.
  const second = value[1];
  if (second === "/" || second === "\\") return "/";
  return value;
}

/** After signing in, go back where the user was sent from (an invitation link), else home. */
export function useAfterAuth() {
  const navigate = useNavigate();
  return (redirect: string | undefined) => {
    void navigate({ to: safeRedirect(redirect) });
  };
}

/**
 * How long a success screen stays before it moves on. Long enough to read a short sentence, short
 * enough that nobody wonders whether the page is stuck.
 */
export const CONFIRMATION_MS = 2600;

/**
 * Moves to `to` once `active` is true, after the confirmation has been on screen long enough to
 * read, and carries a notice so the destination can repeat it.
 *
 * The notice is what makes the delay safe to keep short: the message is not lost when the screen
 * changes, because the next screen says it again. Reduced motion is irrelevant here — nothing is
 * animated — but an unmount cancels the timer, so a user who follows the visible link first is
 * never navigated a second time underneath whatever they opened.
 */
export function useConfirmedRedirect(active: boolean, notice: AuthNotice | undefined, to = "/sign-in") {
  const navigate = useNavigate();
  useEffect(() => {
    if (!active) return;
    const timer = setTimeout(() => {
      void navigate({ to, ...(notice === undefined ? {} : { search: { notice } }), replace: true });
    }, CONFIRMATION_MS);
    return () => clearTimeout(timer);
  }, [active, notice, to, navigate]);
}
