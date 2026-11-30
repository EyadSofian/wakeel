/**
 * Whether the session ending was the user's own doing.
 *
 * Two things react when the session goes: the sign-out control, which knows the user asked, and
 * `RequireSession`, which only knows a protected screen no longer has a session. Both navigate, and
 * `RequireSession` lands last, so without this the person who deliberately signed out was told
 * their session had expired — the one message that makes a user wonder whether something went
 * wrong. A deliberate sign-out hands its navigation to the control and `RequireSession` stands
 * aside.
 *
 * Module scope rather than React state on purpose: the two readers are in different trees, the flag
 * outlives the unmount that the sign-out itself causes, and it is a single boolean about this tab.
 */
let deliberate = false;

/** Called the moment the user asks to sign out, before the request goes. */
export function markSignOut(): void {
  deliberate = true;
}

/** Reads the flag and clears it, so one sign-out never explains a later expiry. */
export function consumeSignOut(): boolean {
  const was = deliberate;
  deliberate = false;
  return was;
}
