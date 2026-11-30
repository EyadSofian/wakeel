import { useNavigate } from "@tanstack/react-router";
import { useSignOut } from "../api/queries";
import { useT } from "../i18n";
import { markSignOut } from "./sign-out-intent";

/**
 * Ends the session.
 *
 * There was no way to sign out of the Studio: `useSignOut` existed and nothing called it, so a
 * signed-in person could only leave by clearing the cookie themselves. Found by driving the live
 * site in a browser, not by reading the code.
 *
 * The navigation is explicit, and has to be. `useSignOut` empties the query cache and only then
 * writes the null session, so the observer `RequireSession` is reading has already been detached
 * from the cleared cache and never hears that the session ended: the server returned 204, the
 * cookie was gone, and the workspace carried on rendering as though nothing had happened — a
 * screen that claims you are signed in when you are not. Saying where to go afterwards is also
 * simply clearer than leaving it to a cache side effect.
 */
export function SignOut() {
  const t = useT();
  const navigate = useNavigate();
  const signOut = useSignOut();
  const label = signOut.isPending ? t("auth.signOut.pending") : t("auth.signOut.action");
  return (
    <button
      type="button"
      className="wk-press wk-quiet-control flex h-control items-center rounded-sm px-4 text-body text-secondary transition-colors hover:text-primary disabled:cursor-not-allowed disabled:opacity-50"
      disabled={signOut.isPending}
      onClick={() => {
        // Claimed before the request goes, so RequireSession does not race in and call a
        // deliberate sign-out an expiry.
        markSignOut();
        signOut.mutate(undefined, {
          // Replace, so Back does not return to a workspace this session can no longer read.
          onSettled: () => void navigate({ to: "/sign-in", search: { notice: "signed-out" }, replace: true }),
        });
      }}
    >
      {label}
    </button>
  );
}
