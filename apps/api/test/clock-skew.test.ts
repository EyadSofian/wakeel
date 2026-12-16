import { randomBytes } from "node:crypto";
import type { ModelSummary } from "@wakeel/contracts";
import { grantEntitlement } from "@wakeel/db";
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";
import { type Stack, signUp, startStack } from "./stack";

/**
 * A grant is stamped by the database's clock and is live once `granted_at <= now`. The API decides
 * entitlement with its own clock, so a suite whose host clock runs behind the database container's
 * (a VM clock that is briefly ahead) would see a fresh grant as still in the future and answer for
 * the `free` plan. The test stack's default clock therefore follows the database's.
 */
let stack: Stack;

beforeAll(async () => {
  // Only `Date` is faked, so containers and timers behave as usual.
  vi.useFakeTimers({ toFake: ["Date"], shouldAdvanceTime: true });
  vi.setSystemTime(new Date(Date.now() - 5_000));
  stack = await startStack({ platformProviders: ["openai"] });
});
afterAll(async () => {
  vi.useRealTimers();
  await stack?.stop();
});

describe("an API whose host clock runs behind the database", () => {
  test("still sees a fresh grant as live", async () => {
    const owner = await signUp(stack.app);
    const res = await owner.send("POST", "/v1/workspaces", {
      name: "Skew",
      slug: `sk-${randomBytes(4).toString("hex")}`,
    });
    const id = res.json().id as string;
    const userId = (await owner.get("/v1/auth/session")).json().user.id as string;
    await stack.db.withWorkspace(id, (tx) =>
      grantEntitlement(tx, { planKey: "starter", planVersion: 1, reason: "clock skew test", grantedBy: userId }),
    );
    const models = (await owner.get(`/v1/workspaces/${id}/models`)).json().data as ModelSummary[];
    expect(models.find((m) => m.id === "gpt-6.1-sol")).toMatchObject({ inPlan: false });
  });
});
