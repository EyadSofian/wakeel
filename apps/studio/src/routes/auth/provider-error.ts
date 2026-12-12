import type { Tone } from "@wakeel/ui";
import type { MessageKey } from "../../i18n";

/**
 * What a failed social sign-in means, in our own words.
 *
 * better-auth does not answer the Studio here. It redirects the browser to `/sign-in` with its own
 * code in the query string, so whatever it puts there is the first thing the person reads. Left
 * alone it read `?error=account+not+linked`: a true statement, in a place no one looks, with
 * nothing to do about it. This turns each code we know into a title and a next step, and anything
 * we do not know into one honest sentence rather than a raw code.
 */
export type ProviderProblem = {
  readonly title: MessageKey;
  readonly fix: MessageKey;
  /**
   * How loudly to say it.
   *
   * Not every one of these is a fault. Shown in red, the unlinked-account message was the heaviest
   * thing on the screen — heavier than the primary action — for news that amounts to "you are
   * nearly there, confirm your address". Red is kept for what actually broke.
   */
  readonly tone: Tone;
};

/*
 * better-auth's own spellings. It sends `account not linked` with spaces, which arrive as `+`, and
 * other codes with underscores, so both shapes are normalised before the lookup.
 *
 * `account_not_linked` is the one that brought this file into being, and it is not a fault: there
 * is a password account on that address which has not confirmed itself yet, and ADR-066 §4 refuses
 * to attach a provider identity to an unconfirmed account. Confirming it is what unblocks Google,
 * so that is what the message says.
 */
const PROBLEMS: Readonly<Record<string, ProviderProblem>> = {
  account_not_linked: { title: "auth.provider.notLinked", fix: "auth.provider.notLinkedFix", tone: "warning" },
  email_not_verified: { title: "auth.provider.notLinked", fix: "auth.provider.notLinkedFix", tone: "warning" },
  signup_disabled: { title: "auth.provider.signUpClosed", fix: "auth.provider.signUpClosedFix", tone: "warning" },
  state_mismatch: { title: "auth.provider.expired", fix: "auth.provider.expiredFix", tone: "error" },
  state_not_found: { title: "auth.provider.expired", fix: "auth.provider.expiredFix", tone: "error" },
  please_restart_the_process: { title: "auth.provider.expired", fix: "auth.provider.expiredFix", tone: "error" },
  access_denied: { title: "auth.provider.declined", fix: "auth.provider.declinedFix", tone: "warning" },
};

const UNKNOWN: ProviderProblem = { title: "auth.provider.failed", fix: "auth.provider.failedFix", tone: "error" };

/**
 * Normalises one of better-auth's redirect codes and reads its meaning. An unrecognised or empty
 * code still produces a problem to show: a sign-in that failed silently is worse than one
 * described in general terms.
 */
export function providerProblem(code: string): ProviderProblem {
  const key = code
    .trim()
    .toLowerCase()
    .replace(/[\s+-]+/g, "_");
  return PROBLEMS[key] ?? UNKNOWN;
}
