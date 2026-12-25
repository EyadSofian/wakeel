import type { BillingClaim, WorkspaceSummary } from "@wakeel/contracts/browser";
import { describe, expect, test } from "vitest";
import {
  CLAIM_POLL_MS,
  CLAIM_WAIT_MS,
  claimPollInterval,
  firstChoice,
  ownedWorkspaces,
  type WelcomePhase,
  welcomePhase,
} from "./welcome-model";

const T0 = 1_000_000;
const WS = "ws_01m7a256m0a13warwhczsjhx9g";

const ws = (id: string, role: WorkspaceSummary["role"]): WorkspaceSummary => ({
  id,
  name: id,
  slug: id,
  role,
  access: "all",
});

describe("welcomePhase", () => {
  const ready: BillingClaim = { state: "ready", planKey: "business", interval: "monthly" };
  const waiting: BillingClaim = { state: "waiting", planKey: "business", interval: "monthly" };
  const claimed: BillingClaim = { state: "claimed", planKey: "business", interval: "monthly", workspaceId: WS };

  test.each<[string, BillingClaim | undefined, number, WelcomePhase]>([
    ["no answer yet", undefined, T0, "loading"],
    ["nothing in this browser", { state: "none" }, T0, "none"],
    ["paid and not given to a workspace", ready, T0, "ready"],
    ["already given to a workspace", claimed, T0, "claimed"],
    ["checkout opened, Polar not heard from", waiting, T0 + 1_000, "waiting"],
    ["still waiting just before the limit", waiting, T0 + CLAIM_WAIT_MS - 1, "waiting"],
    ["waited the full two minutes", waiting, T0 + CLAIM_WAIT_MS, "late"],
    // A payment that lands after the warning still moves on: only the api's answer decides.
    ["paid after the warning", ready, T0 + CLAIM_WAIT_MS * 3, "ready"],
  ])("%s", (_name, claim, now, phase) => {
    expect(welcomePhase(claim, T0, now)).toBe(phase);
  });

  test("waits two minutes, asking every three seconds", () => {
    expect(CLAIM_WAIT_MS).toBe(120_000);
    expect(CLAIM_POLL_MS).toBe(3_000);
  });
});

describe("claimPollInterval", () => {
  test.each<[WelcomePhase, number | false]>([
    ["loading", false],
    ["waiting", CLAIM_POLL_MS],
    ["late", false],
    ["ready", false],
    ["claimed", false],
    ["none", false],
  ])("%s", (phase, interval) => {
    expect(claimPollInterval(phase)).toBe(interval);
  });
});

describe("ownedWorkspaces", () => {
  test("keeps only the workspaces the person owns, in the api's order", () => {
    const list = [ws("a", "admin"), ws("b", "owner"), ws("c", "viewer"), ws("d", "owner"), ws("e", "builder")];
    expect(ownedWorkspaces(list).map((w) => w.id)).toEqual(["b", "d"]);
  });

  test("an empty list stays empty", () => {
    expect(ownedWorkspaces([])).toEqual([]);
  });
});

describe("firstChoice", () => {
  test("no workspace owned: the new-workspace form", () => {
    expect(firstChoice([])).toBe("new");
  });

  test("one workspace owned: it is chosen", () => {
    expect(firstChoice([ws("only", "owner")])).toBe("only");
  });

  // A purchase given to the wrong workspace cannot be moved from here, so nothing is guessed.
  test("several owned: nothing chosen until the person picks", () => {
    expect(firstChoice([ws("a", "owner"), ws("b", "owner")])).toBeNull();
  });
});
