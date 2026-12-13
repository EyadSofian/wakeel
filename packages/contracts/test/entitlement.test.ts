import { describe, expect, test } from "vitest";
import {
  DEFAULT_TRIAL_SECONDS,
  type EntitlementInput,
  type ExtensionDecision,
  entitlementOf,
  extensionDecision,
  TRIAL_EXTENSION_MAX_COUNT,
  TRIAL_EXTENSION_MAX_TOTAL_SECONDS,
  type TrialRecord,
  trialEndsAt,
  trialIsLive,
} from "../src/entitlement";

/** The refusal reason, or undefined when allowed: narrows the union so a test can read it. */
const reasonOf = (d: ExtensionDecision) => (d.allowed ? undefined : d.reason);

const NOW = new Date("2026-12-10T12:00:00.000Z");
const WS = "ws_00000000000000000000000001";

const trial = (over: Partial<TrialRecord> = {}): TrialRecord => ({
  id: "trl_00000000000000000000000001",
  workspaceId: WS,
  planKey: "standard",
  status: "active",
  startedAt: new Date("2026-12-10T00:00:00.000Z"),
  endsAt: new Date("2026-12-12T00:00:00.000Z"),
  originalEndsAt: new Date("2026-12-12T00:00:00.000Z"),
  extendedSeconds: 0,
  extensionCount: 0,
  ...over,
});

const input = (over: Partial<EntitlementInput> = {}): EntitlementInput => ({
  workspacePlan: "free",
  subscription: undefined,
  trial: undefined,
  grants: [],
  ...over,
});

describe("the trial is 48 hours, and the server decides when it ends", () => {
  test("the default is 48 hours", () => {
    expect(DEFAULT_TRIAL_SECONDS).toBe(48 * 60 * 60);
  });

  test("the end is computed from the server's now plus the duration", () => {
    expect(trialEndsAt(NOW, DEFAULT_TRIAL_SECONDS).toISOString()).toBe("2026-12-12T12:00:00.000Z");
  });

  /*
   * A client-supplied duration is the clock-manipulation route. trialEndsAt takes seconds from
   * configuration, and refuses a value that is not a sane positive duration, so a smuggled
   * negative or absurd number cannot mint an endless trial.
   */
  test.each([0, -1, -86_400, Number.NaN, Number.POSITIVE_INFINITY, 400 * 24 * 60 * 60])(
    "a duration of %s is refused",
    (seconds) => {
      expect(() => trialEndsAt(NOW, seconds)).toThrow();
    },
  );
});

describe("whether a trial is live is derived, never read from a status column", () => {
  test("an active trial before its end is live", () => {
    expect(trialIsLive(trial(), NOW)).toBe(true);
  });

  /*
   * The point of deriving it: a janitor that never runs leaves status 'active' for ever. Access
   * must stop at ends_at regardless, so a stalled worker cannot extend anybody's trial.
   */
  test("a trial whose end has passed is not live, even while its status still says active", () => {
    const stale = trial({ endsAt: new Date("2026-12-10T11:59:59.000Z"), status: "active" });
    expect(trialIsLive(stale, NOW)).toBe(false);
  });

  test("the boundary is exclusive: at exactly ends_at the trial is over", () => {
    expect(trialIsLive(trial({ endsAt: NOW }), NOW)).toBe(false);
  });

  test.each(["expired", "terminated", "converted"] as const)("a %s trial is not live", (status) => {
    expect(trialIsLive(trial({ status, endsAt: new Date("2026-12-31T00:00:00.000Z") }), NOW)).toBe(false);
  });

  test("a terminated trial is not live even with time left, which is what termination means", () => {
    const killed = trial({ status: "terminated", endsAt: new Date("2026-12-12T00:00:00.000Z") });
    expect(trialIsLive(killed, NOW)).toBe(false);
  });
});

describe("entitlement is derived and server-authoritative", () => {
  test("no trial and no grant is the free plan", () => {
    expect(entitlementOf(input(), NOW)).toEqual({ planKey: "free", source: "none", trialEndsAt: undefined });
  });

  test("a live trial entitles its plan", () => {
    expect(entitlementOf(input({ trial: trial() }), NOW)).toEqual({
      planKey: "standard",
      source: "trial",
      trialEndsAt: trial().endsAt,
    });
  });

  /*
   * Expiry restricts capability and nothing else. It does not delete data and does not touch
   * membership — the workspace stays readable to its members (ADR-078 §5).
   */
  test("an expired trial falls back to free rather than removing anything", () => {
    const expired = trial({ endsAt: new Date("2026-12-09T00:00:00.000Z") });
    expect(entitlementOf(input({ trial: expired }), NOW).planKey).toBe("free");
  });

  test("a live grant entitles its plan", () => {
    const grants = [{ planKey: "enterprise", grantedAt: NOW, expiresAt: undefined, revokedAt: undefined }];
    expect(entitlementOf(input({ grants }), NOW)).toEqual({
      planKey: "enterprise",
      source: "grant",
      trialEndsAt: undefined,
    });
  });

  test("a revoked grant entitles nothing", () => {
    const grants = [
      { planKey: "enterprise", grantedAt: NOW, expiresAt: undefined, revokedAt: new Date("2026-12-10T01:00:00.000Z") },
    ];
    expect(entitlementOf(input({ grants }), NOW).planKey).toBe("free");
  });

  test("an expired grant entitles nothing", () => {
    const grants = [
      {
        planKey: "enterprise",
        grantedAt: new Date("2026-12-01T00:00:00.000Z"),
        expiresAt: new Date("2026-12-09T00:00:00.000Z"),
        revokedAt: undefined,
      },
    ];
    expect(entitlementOf(input({ grants }), NOW).planKey).toBe("free");
  });

  /*
   * A grant is the deliberate, audited override, so it wins over a trial. Otherwise an operator
   * who has just given a customer a paid plan would watch it be ignored until the trial ran out.
   */
  test("a grant outranks a live trial", () => {
    const grants = [{ planKey: "enterprise", grantedAt: NOW, expiresAt: undefined, revokedAt: undefined }];
    expect(entitlementOf(input({ trial: trial(), grants }), NOW).source).toBe("grant");
  });

  test("the stored workspace plan is a cache and is used only when nothing else applies", () => {
    expect(entitlementOf(input({ workspacePlan: "standard" }), NOW)).toEqual({
      planKey: "standard",
      source: "plan",
      trialEndsAt: undefined,
    });
  });

  /*
   * The brief: entitlement must never be overridable by the client. The input has no field a
   * browser could set — it is assembled from stored rows — and this pins that shape.
   */
  test("the entitlement input carries nothing a client could supply", () => {
    expect(Object.keys(input()).sort()).toEqual(["grants", "subscription", "trial", "workspacePlan"]);
  });

  /** ADR-098 §1: the version a customer is on travels with the decision, so its limits apply. */
  test("the deciding grant's or trial's plan version is the entitlement's", () => {
    const grant = { planKey: "business", planVersion: 1, grantedAt: NOW, expiresAt: undefined, revokedAt: undefined };
    expect(entitlementOf(input({ grants: [grant] }), NOW)).toMatchObject({ planKey: "business", planVersion: 1 });
    expect(entitlementOf(input({ trial: trial({ planKey: "starter", planVersion: 3 }) }), NOW)).toMatchObject({
      planKey: "starter",
      planVersion: 3,
    });
    expect(entitlementOf(input({ workspacePlan: "agency" }), NOW).planVersion).toBeUndefined();
  });
});

describe("extensions are bounded, so a mis-click cannot grant a year", () => {
  test("an ordinary extension is allowed", () => {
    expect(extensionDecision(trial(), 24 * 60 * 60)).toEqual({ allowed: true });
  });

  test("the total extension is capped", () => {
    const decision = extensionDecision(trial(), TRIAL_EXTENSION_MAX_TOTAL_SECONDS + 1);
    expect(decision.allowed).toBe(false);
    expect(reasonOf(decision)).toContain("total");
  });

  test("the cap counts what was already added, not only this request", () => {
    const used = trial({ extendedSeconds: TRIAL_EXTENSION_MAX_TOTAL_SECONDS - 60, extensionCount: 1 });
    expect(extensionDecision(used, 120).allowed).toBe(false);
  });

  test("the number of extensions is capped", () => {
    const many = trial({ extensionCount: TRIAL_EXTENSION_MAX_COUNT });
    const decision = extensionDecision(many, 60);
    expect(decision.allowed).toBe(false);
    expect(reasonOf(decision)).toContain("times");
  });

  test.each([0, -60, Number.NaN])("an extension of %s seconds is refused", (seconds) => {
    expect(extensionDecision(trial(), seconds).allowed).toBe(false);
  });

  test.each(["expired", "terminated", "converted"] as const)("a %s trial cannot be extended", (status) => {
    expect(extensionDecision(trial({ status }), 3600).allowed).toBe(false);
  });
});
