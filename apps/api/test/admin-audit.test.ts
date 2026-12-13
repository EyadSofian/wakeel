import { AdminAuditFacets, AdminAuditPage } from "@wakeel/contracts";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { adminWith, customerWorkspace } from "./admin-helpers";
import { type Stack, signUp, startStack } from "./stack";

/** `GET /v1/admin/audit` (ADR-103 §7) over HTTP: paging, filters, and who may read it. */

let stack: Stack;

beforeAll(async () => {
  stack = await startStack({});
});

afterAll(async () => {
  await stack?.stop();
});

const page = async (
  admin: { get(u: string): Promise<{ statusCode: number; body: string; json(): unknown }> },
  qs = "",
) => {
  const res = await admin.get(`/v1/admin/audit${qs}`);
  expect(res.statusCode, res.body).toBe(200);
  return AdminAuditPage.parse(res.json());
};

describe("the audit list", () => {
  test("pages with a cursor, serves each entry once, and names the actor", async () => {
    const admin = await adminWith(stack, "superadmin");
    const people = [await signUp(stack.app), await signUp(stack.app), await signUp(stack.app)];
    for (const p of people)
      await admin.send("POST", `/v1/admin/users/${p.userId}/sign-out`, { reason: "Customer asked to be signed out." });

    const first = await page(admin, `?actorUserId=${admin.userId}&limit=2`);
    expect(first.entries).toHaveLength(2);
    expect(first.hasMore).toBe(true);
    expect(first.entries[0]).toMatchObject({ actorUserId: admin.userId, actorEmail: admin.email });

    const second = await page(admin, `?actorUserId=${admin.userId}&limit=2&cursor=${first.entries[1]?.id}`);
    const seen = [...first.entries, ...second.entries].map((e) => e.id);
    expect(new Set(seen).size).toBe(seen.length);
    // The step-up and three sign-outs.
    expect(seen).toHaveLength(4);
    expect(second.hasMore).toBe(false);
  });

  test("filters by action, workspace and date", async () => {
    const admin = await adminWith(stack, "superadmin");
    const { workspaceId } = await customerWorkspace(stack);
    await admin.send("POST", `/v1/admin/workspaces/${workspaceId}/trial`, { planKey: "business" });

    const byAction = await page(admin, `?actorUserId=${admin.userId}&action=trial.activate`);
    expect(byAction.entries.map((e) => e.action)).toEqual(["trial.activate"]);
    const byWorkspace = await page(admin, `?targetWorkspaceId=${workspaceId}`);
    expect(byWorkspace.entries.every((e) => e.targetWorkspaceId === workspaceId)).toBe(true);
    expect(byWorkspace.entries).toHaveLength(1);

    const future = new Date(Date.now() + 86_400_000).toISOString();
    expect((await page(admin, `?actorUserId=${admin.userId}&from=${encodeURIComponent(future)}`)).entries).toEqual([]);
    const past = new Date(Date.now() - 86_400_000).toISOString();
    expect((await page(admin, `?actorUserId=${admin.userId}&to=${encodeURIComponent(past)}`)).entries).toEqual([]);
  });

  test("a malformed filter or an unknown cursor is a validation error", async () => {
    const admin = await adminWith(stack, "superadmin");
    for (const qs of [
      "?targetWorkspaceId=not-a-workspace",
      "?actorUserId=nope",
      "?action=DROP%20TABLE",
      "?from=yesterday",
      "?limit=0",
      "?cursor=aal_00000000000000000000000000",
      "?cursor=junk",
    ]) {
      const res = await admin.get(`/v1/admin/audit${qs}`);
      expect(res.statusCode, `${qs}: ${res.body}`).toBe(400);
      expect(res.json().code).toBe("validation_failed");
    }
  });

  test("facets list the actions and people, and a customer cannot read them", async () => {
    const admin = await adminWith(stack, "superadmin");
    await admin.send("POST", `/v1/admin/users/${(await signUp(stack.app)).userId}/sign-out`, {
      reason: "Customer asked to be signed out.",
    });
    const facets = AdminAuditFacets.parse((await admin.get("/v1/admin/audit/facets")).json());
    expect(facets.actions).toContain("user.sign_out");
    expect(facets.actors.map((a) => a.id)).toContain(admin.userId);

    const outsider = await signUp(stack.app);
    const refused = await outsider.get("/v1/admin/audit/facets");
    expect(refused.statusCode).toBe(403);
  });
});
