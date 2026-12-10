import { describe, expect, test } from "vitest";
import {
  formatLock,
  LOCK_TTL_MS,
  type Lock,
  lockDecision,
  parseLock,
  releasedLock,
  releaseOwner,
  revisionDecision,
} from "../release-guards";

const NOW = new Date("2026-12-10T18:00:00.000Z");
const HELD_BY_ME = "eyad/run-aaaa";
const HELD_BY_OTHER = "sam/run-bbbb";
const REV = "e981aaf8e6ae1287432ce5f8f01edc6f8204e35b";

describe("the deploy lock's wire format", () => {
  test("a lock survives a round trip", () => {
    const lock: Lock = { holder: HELD_BY_ME, expiresAt: new Date("2026-12-10T18:20:00.000Z"), revision: REV };
    expect(parseLock(formatLock(lock))).toEqual(lock);
  });

  test.each([
    ["", "empty"],
    ["   ", "blank"],
    ["only-a-holder", "no separators"],
    ["holder~not-a-date~rev", "an unreadable expiry"],
    ["holder~2026-12-10T18:20:00.000Z", "a missing revision"],
  ])("%s is not a lock (%s)", (raw) => {
    expect(parseLock(raw)).toBeUndefined();
  });

  /*
   * The lock is written with `railway variables --set NAME=value`, and on Windows that goes
   * through a shell. A `|` separator was read as a pipe: the command was torn in half, the write
   * failed, and every release believed it was alone. The separator must be inert to a shell.
   */
  test("the separator is not something a shell would act on", () => {
    const stored = formatLock({ holder: HELD_BY_ME, expiresAt: NOW, revision: REV });
    expect(stored).not.toMatch(/[|&;<>()$`"'\\*?[\]{}!#%^\s]/);
  });

  /*
   * The variable is absent until the first release, and Railway hands back an empty string for a
   * variable that was set and then cleared. Neither is a held lock, and neither may be read as one.
   */
  test("an absent variable is not a held lock", () => {
    expect(parseLock(undefined)).toBeUndefined();
  });
});

describe("who may deploy", () => {
  test("nobody holds it, so anyone may take it", () => {
    expect(lockDecision({ lock: undefined, now: NOW, holder: HELD_BY_ME })).toEqual({ allowed: true });
  });

  test("another release is in flight, so this one waits", () => {
    const lock: Lock = { holder: HELD_BY_OTHER, expiresAt: new Date("2026-12-10T18:20:00.000Z"), revision: REV };
    const decision = lockDecision({ lock, now: NOW, holder: HELD_BY_ME });
    expect(decision.allowed).toBe(false);
    expect(decision.reason).toContain(HELD_BY_OTHER);
    // The holder has to be named, or the person blocked cannot find out who to ask.
    expect(decision.reason).toContain("18:20");
  });

  test("my own lock does not block me, so a retry works", () => {
    const lock: Lock = { holder: HELD_BY_ME, expiresAt: new Date("2026-12-10T18:20:00.000Z"), revision: REV };
    expect(lockDecision({ lock, now: NOW, holder: HELD_BY_ME })).toEqual({ allowed: true });
  });

  /*
   * A release that crashes between taking the lock and releasing it must not wedge every later
   * release for ever. The lock expires, so the worst case is a wait, not a locked-out project.
   */
  test("an expired lock is ignored", () => {
    const lock: Lock = { holder: HELD_BY_OTHER, expiresAt: new Date("2026-12-10T17:59:59.000Z"), revision: REV };
    expect(lockDecision({ lock, now: NOW, holder: HELD_BY_ME })).toEqual({ allowed: true });
  });

  /*
   * Releasing writes an expired lock rather than clearing the variable: Railway refuses
   * `--set NAME=` outright, and `variable delete` has no `--skip-deploys`. The first live run of
   * the lock could acquire but not release, which would have blocked every later release for the
   * full 20 minutes.
   */
  test("a released lock does not block the next release", () => {
    const released = releasedLock(HELD_BY_ME, REV);
    expect(lockDecision({ lock: released, now: NOW, holder: HELD_BY_OTHER })).toEqual({ allowed: true });
  });

  test("a released lock survives being stored and read back", () => {
    const parsed = parseLock(formatLock(releasedLock(HELD_BY_ME, REV)));
    expect(parsed).toBeDefined();
    expect(lockDecision({ lock: parsed, now: NOW, holder: HELD_BY_OTHER })).toEqual({ allowed: true });
  });

  test("a released lock is never empty, because Railway refuses an empty value", () => {
    expect(formatLock(releasedLock(HELD_BY_ME, REV)).length).toBeGreaterThan(0);
  });

  test("the lock expires in well under an hour, so a crash costs a wait and not a day", () => {
    expect(LOCK_TTL_MS).toBeLessThanOrEqual(30 * 60 * 1000);
    expect(LOCK_TTL_MS).toBeGreaterThanOrEqual(5 * 60 * 1000);
  });
});

describe("which revision may be deployed", () => {
  const base = { head: REV, dirty: false, onDefaultBranch: true, force: false };

  test("a clean, integrated revision is allowed", () => {
    expect(revisionDecision(base)).toEqual({ allowed: true });
  });

  /*
   * This is the check that would have stopped the 10 December regression: a session deployed
   * p18-7-studio-pro, a branch that was never merged, over the released auth build. Being on a
   * branch is fine; deploying a commit that is not on origin/main is not.
   */
  test("a revision that is not on the default branch is refused", () => {
    const decision = revisionDecision({ ...base, onDefaultBranch: false });
    expect(decision.allowed).toBe(false);
    expect(decision.reason).toContain("origin/main");
  });

  test("an uncommitted change is refused, so the deployed revision means something", () => {
    const decision = revisionDecision({ ...base, dirty: true });
    expect(decision.allowed).toBe(false);
    expect(decision.reason).toContain("commit");
  });

  /*
   * A rollback has to be able to ship a commit that is no longer the tip, so there is a way past
   * the check. It is explicit, and it is never the default.
   */
  test("force allows an unintegrated revision, and says so", () => {
    const decision = revisionDecision({ ...base, onDefaultBranch: false, force: true });
    expect(decision.allowed).toBe(true);
    expect(decision.warning).toContain("not on origin/main");
  });

  test("force does not excuse an uncommitted change", () => {
    expect(revisionDecision({ ...base, dirty: true, force: true }).allowed).toBe(false);
  });
});

describe("the release owner", () => {
  test("a named owner is used", () => {
    expect(releaseOwner({ WAKEEL_RELEASE_OWNER: "eyad" })).toBe("eyad");
  });

  test.each([{}, { WAKEEL_RELEASE_OWNER: "" }, { WAKEEL_RELEASE_OWNER: "   " }])(
    "an unnamed owner is refused (%j)",
    (env) => {
      expect(() => releaseOwner(env)).toThrow(/WAKEEL_RELEASE_OWNER/);
    },
  );

  test("the owner is not allowed to look like a lock, which would let it forge one", () => {
    expect(() => releaseOwner({ WAKEEL_RELEASE_OWNER: "eyad~2026-12-10T18:20:00.000Z~dead" })).toThrow();
  });

  /*
   * The owner's name is interpolated into a Windows shell command line to write the lock, so
   * anything the shell reads as syntax has to be refused rather than escaped.
   */
  test.each([
    "eyad & whoami",
    "eyad | whoami",
    "eyad; whoami",
    "eyad `whoami`",
    "eyad $(whoami)",
    "eyad %USERNAME%",
    "eyad^",
    'eyad"',
    "eyad with spaces",
    "eyad\nsam",
  ])("a name a shell would act on is refused: %j", (name) => {
    expect(() => releaseOwner({ WAKEEL_RELEASE_OWNER: name })).toThrow(/only letters, digits/);
  });

  test.each(["eyad", "eyad.sofian", "eyad-s", "eyad_s", "Eyad99"])("an ordinary handle is accepted: %s", (name) => {
    expect(releaseOwner({ WAKEEL_RELEASE_OWNER: name })).toBe(name);
  });
});
