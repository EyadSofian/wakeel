import { useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { useSession } from "../../api/queries";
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

/** The screens that mean nothing to someone who is already signed in. */
const AUTH_PATHS = ["/sign-in", "/sign-up"];

/**
 * Where to go after signing in, never back to an auth screen.
 *
 * `?redirect=` can name any same-origin path, including the one the user just came from. Sending
 * them back to /sign-in would be a loop they cannot leave by any means except editing the address
 * bar, so an auth path is treated the same way as a hostile one: it falls back to home.
 */
function afterAuthTarget(redirect: string | undefined): string {
  const target = safeRedirect(redirect);
  const path = target.split("?")[0] ?? target;
  return AUTH_PATHS.includes(path) ? "/" : target;
}

/**
 * After signing in, go back where the user was sent from (an invitation link), else home.
 *
 * It replaces rather than pushes. Pushing left the sign-in screen in history, so Back after a
 * successful sign-in put the form up again — with its stale "you are signed out" notice — while
 * the session was alive the whole time. That reads as the sign-in not having worked.
 */
export function useAfterAuth() {
  const navigate = useNavigate();
  return (redirect: string | undefined) => {
    void navigate({ to: afterAuthTarget(redirect), replace: true });
  };
}

/**
 * Sends someone who is already signed in away from an auth screen.
 *
 * Replacing history covers the ordinary Back, but not a bookmark, a typed address, a restored tab
 * or a Back that crosses a full page load. Those are all ways to arrive at /sign-in holding a
 * valid session, and the form is not just useless there, it is misleading. This is the mirror of
 * RequireSession: that one keeps signed-out people out of the product, this one keeps signed-in
 * people out of the door.
 *
 * Returns true while the answer is still unknown as well as while the move is pending, so the
 * caller renders nothing rather than flashing a form the person is about to be taken away from.
 *
 * Waiting for the pending state is the whole point. Returning false while the session was still
 * being fetched painted the sign-in form first and navigated a moment later, so arriving at
 * /sign-in with a live session — Back, a bookmark, a restored tab — flashed the form every time.
 * A blank moment on a screen that is about to be replaced is not noticeable; a form that appears
 * and is snatched away is.
 */
export function useRedirectIfSignedIn(redirect?: string): boolean {
  const session = useSession();
  const navigate = useNavigate();
  const signedIn = Boolean(session.data);
  useEffect(() => {
    if (!signedIn) return;
    void navigate({ to: afterAuthTarget(redirect), replace: true });
  }, [signedIn, redirect, navigate]);
  return signedIn || session.isPending;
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
