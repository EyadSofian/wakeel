import type { BillingClaim, WorkspaceSummary } from "@wakeel/contracts/browser";

/**
 * The decisions behind `/billing/welcome` (ADR-106 amendment 9, pay first and sign up after), kept
 * apart from the screen so they are tested without a browser. Nothing here grants anything: the
 * purchase is wherever `GET /v1/billing/claim` says it is.
 */

/** How long the page waits for Polar's webhook before it says so. */
export const CLAIM_WAIT_MS = 120_000;
/** How often it asks the api again while it waits. */
export const CLAIM_POLL_MS = 3_000;

/**
 * Where the welcome page stands: `loading` until the api answers, then the claim's own state, with
 * `late` once two minutes of `waiting` have passed without Polar's word.
 */
export type WelcomePhase = "loading" | "waiting" | "late" | "ready" | "claimed" | "none";

export function welcomePhase(claim: BillingClaim | undefined, startedAt: number, now: number): WelcomePhase {
  if (claim === undefined) return "loading";
  if (claim.state !== "waiting") return claim.state;
  return now - startedAt >= CLAIM_WAIT_MS ? "late" : "waiting";
}

/** The claim query's refetch interval: polling only while waiting. */
export const claimPollInterval = (phase: WelcomePhase): number | false => (phase === "waiting" ? CLAIM_POLL_MS : false);

/** The workspaces a purchase can go to: only an owner holds `billing.manage`, which the api checks. */
export function ownedWorkspaces(list: readonly WorkspaceSummary[]): WorkspaceSummary[] {
  return list.filter((w) => w.role === "owner");
}

/** What the page offers first: the only owned workspace, a new one, or nothing until the person picks. */
export type WelcomeChoice = string | "new" | null;

export function firstChoice(owned: readonly WorkspaceSummary[]): WelcomeChoice {
  if (owned.length === 0) return "new";
  if (owned.length === 1) return owned[0]?.id ?? null;
  // A purchase given to the wrong workspace cannot be moved from here, so the person chooses.
  return null;
}
