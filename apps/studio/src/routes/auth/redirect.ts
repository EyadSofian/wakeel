import { useNavigate } from "@tanstack/react-router";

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
