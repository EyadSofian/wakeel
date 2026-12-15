/**
 * The decisions a release has to make before it uploads anything, as pure functions.
 *
 * On 10 December a session deployed `p18-7-studio-pro` — a branch that was never merged — over the
 * released auth build. Production then had no email verification, no rate limit on verification
 * sends, and every error document named a host that does not exist. Nothing in Railway prevents
 * this: a deployment is whatever the last caller uploaded, and two sessions racing is normal.
 *
 * Two rules together stop it:
 *
 *  - **Revision validation.** Only a commit that is on `origin/main` may be deployed. A stale
 *    branch is refused before the build starts, so losing the race costs nothing.
 *  - **A deploy lock.** A short-lived claim, kept in a Railway variable so every session can see
 *    it, held while one release runs. It is advisory — a determined caller can still run
 *    `railway up` — so it is a guard against the accident, which is what actually happened, and
 *    not a security boundary.
 *
 * They live here, away from the I/O, so each one can be tested without Railway or a git checkout.
 */

/** How long a claim lasts. Long enough for a slow build, short enough that a crash costs a wait. */
export const LOCK_TTL_MS = 20 * 60 * 1000;

/**
 * The separator in the lock variable. The holder may not contain it, so a holder cannot forge one.
 *
 * Not `|`. The lock is written through `railway variables --set NAME=value`, and on Windows the
 * Railway CLI is a `.cmd` shim that has to be spawned through a shell — which read the `|` as a
 * pipe and tore the command in half, so the lock was never written and every release thought it
 * was alone. `~` is inert in both cmd.exe and sh.
 */
const SEP = "~";

/**
 * What a release owner's name may contain.
 *
 * Deliberately narrow. The name reaches a Windows shell command line, so anything the shell reads
 * as syntax — a space, a quote, `&`, `|`, `>`, `%`, `^` — would at best split the argument and at
 * worst run as a command. Rejecting everything but these characters is simpler to be sure of than
 * escaping, and it subsumes the separator check.
 */
const OWNER_ALLOWED = /^[A-Za-z0-9._-]+$/;

export interface Lock {
  /** Who holds it: the release owner and this run, so a retry recognises its own claim. */
  holder: string;
  expiresAt: Date;
  /** The revision being shipped, so a stuck lock says what was in flight. */
  revision: string;
}

/** The lock as it is stored: `holder|expiry|revision`. */
export function formatLock(lock: Lock): string {
  return [lock.holder, lock.expiresAt.toISOString(), lock.revision].join(SEP);
}

/**
 * Reads a stored lock, or `undefined` when there is nothing readable there.
 *
 * Absent, empty and malformed all mean the same thing: no lock. Railway returns an empty string
 * for a variable that was set and then cleared, and a half-written value must never be mistaken
 * for a held lock — that would block every release until someone deleted the variable by hand.
 */
export function parseLock(raw: string | undefined): Lock | undefined {
  if (raw === undefined) return undefined;
  const parts = raw.trim().split(SEP);
  if (parts.length !== 3) return undefined;
  const [holder, expiry, revision] = parts;
  if (holder === undefined || holder.trim() === "") return undefined;
  if (revision === undefined || revision.trim() === "") return undefined;
  if (expiry === undefined) return undefined;
  const expiresAt = new Date(expiry);
  if (Number.isNaN(expiresAt.getTime())) return undefined;
  return { holder, expiresAt, revision };
}

/**
 * The lock, released.
 *
 * Releasing cannot mean clearing the variable: `railway variables --set NAME=` is refused outright
 * ("Invalid variable format"), and `variable delete` has no `--skip-deploys`, so using it risks the
 * rebuild that lost the 1 December release. Writing a lock that has already expired says the same
 * thing in a form the platform accepts, and leaves a trace of who released what.
 */
export function releasedLock(holder: string, revision: string): Lock {
  return { holder, expiresAt: new Date(0), revision };
}

export interface Decision {
  allowed: boolean;
  /** Why it was refused, written for the person who has to do something about it. */
  reason?: string;
  /** Said out loud on a release that was allowed but is unusual. */
  warning?: string;
}

/**
 * Whether this run may take the deploy lock.
 *
 * Its own expired or self-held lock never blocks it, so a retry after a failed build just works.
 */
export function lockDecision(input: { lock: Lock | undefined; now: Date; holder: string }): Decision {
  const { lock, now, holder } = input;
  if (lock === undefined) return { allowed: true };
  if (lock.holder === holder) return { allowed: true };
  if (lock.expiresAt.getTime() <= now.getTime()) return { allowed: true };
  const until = lock.expiresAt.toISOString().slice(11, 16);
  return {
    allowed: false,
    reason:
      `${lock.holder} is releasing ${lock.revision.slice(0, 8)} and holds the deploy lock until ${until} UTC. ` +
      "Wait for it to finish, or ask them whether it failed.",
  };
}

/**
 * Whether this revision may be deployed.
 *
 * `onDefaultBranch` is the real guard: a commit that is not an ancestor of `origin/main` has not
 * been reviewed or merged, and shipping it is how the released build gets replaced by an older one.
 */
export function revisionDecision(input: {
  head: string;
  dirty: boolean;
  onDefaultBranch: boolean;
  force: boolean;
}): Decision {
  const { head, dirty, onDefaultBranch, force } = input;

  // Checked before force: a dirty tree means the revision recorded is not the code uploaded, so
  // nothing afterwards can be verified. There is no situation where waiving this helps.
  if (dirty) {
    return { allowed: false, reason: "The working tree has uncommitted changes. Commit them before releasing." };
  }

  if (!onDefaultBranch) {
    if (!force) {
      return {
        allowed: false,
        reason:
          `${head.slice(0, 8)} is not on origin/main, so it has not been merged. ` +
          "Merge it first, or pass --force to deploy it anyway and say why in the release notes.",
      };
    }
    return { allowed: true, warning: `${head.slice(0, 8)} is not on origin/main and is being deployed with --force.` };
  }

  return { allowed: true };
}

/**
 * The person answerable for this release.
 *
 * Required, and recorded on the service, so "who deployed this?" has an answer that does not
 * depend on reading CLI metadata. The separator is rejected because the owner goes into the lock.
 */
export function releaseOwner(env: Record<string, string | undefined>): string {
  const owner = (env["WAKEEL_RELEASE_OWNER"] ?? "").trim();
  if (owner === "") {
    throw new Error(
      "WAKEEL_RELEASE_OWNER is not set. A release has one owner; set it to your name so the deployment records who shipped it.",
    );
  }
  if (!OWNER_ALLOWED.test(owner)) {
    throw new Error(
      `WAKEEL_RELEASE_OWNER may use only letters, digits, ".", "-" and "_": got "${owner}". ` +
        "Use a handle rather than a full name.",
    );
  }
  return owner;
}
