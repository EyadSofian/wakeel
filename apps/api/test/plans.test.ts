import { AdminPlan, AdminPlanHistory, AdminPlanList, PublicPlansResponse } from "@wakeel/contracts";
import { grantAdmin, sql } from "@wakeel/db";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { type Browser, STUDIO, type Stack, signUp, startStack } from "./stack";

/**
 * The plan catalogue over HTTP (ADR-098 §§1–2): who may read and change it, that every change is
 * audited, that the public list is cacheable and follows a publish at once in this process.
 * The lifecycle rules themselves are covered against Postgres in `packages/db/test/plans.test.ts`.
 */

let stack: Stack;

beforeAll(async () => {
  stack = await startStack({});
});

afterAll(async () => {
  await stack?.stop();
});

async function adminWith(roleKey: string): Promise<Browser> {
  const browser = await signUp(stack.app);
  await stack.db.platform.execute(
    sql`update users set email_verified = true, two_factor_enabled = true where id = ${browser.userId}`,
  );
  await grantAdmin(stack.db.platform, { userId: browser.userId, roleKey, grantedBy: browser.userId });
  return browser;
}

/** A mutation with an If-Match header, which `Browser.send` does not set. */
const withRevision = (
  browser: Browser,
  method: "PUT" | "POST" | "DELETE",
  url: string,
  ifMatch?: string,
  body?: unknown,
) =>
  stack.app.inject({
    method,
    url,
    headers: {
      cookie: browser.cookie,
      origin: STUDIO,
      "x-csrf-token": browser.csrf,
      ...(ifMatch === undefined ? {} : { "if-match": ifMatch }),
    },
    ...(body === undefined ? {} : { payload: body as object }),
  });

let counter = 0;
const uniqueKey = () => `h_${Date.now().toString(36)}${counter++}`;

const draftBody = (key: string) => ({
  key,
  name: "HTTP plan",
  nameAr: null,
  description: "Created over HTTP.",
  descriptionAr: null,
  limits: { agents: 2, workspaces: 1, members: 2, turnsPerMonth: 500, storageBytes: 1_000_000 },
  capabilities: { agency: false, templates: false, evaluations: false, whiteLabel: false, modelTier: "standard" },
  isPublic: true,
  sortOrder: 900,
  prices: {
    currency: "USD",
    monthly: { amountCents: 1_000, contactSales: false },
    annual: null,
  },
});

const publicPlans = () => stack.app.inject({ method: "GET", url: "/v1/plans" });

describe("GET /v1/plans", () => {
  test("answers without a session, with the seeded plans, cacheable", async () => {
    const res = await publicPlans();
    expect(res.statusCode, res.body).toBe(200);
    expect(res.headers["cache-control"]).toBe("public, max-age=60, stale-while-revalidate=600");
    expect(res.headers.etag).toMatch(/^"[A-Za-z0-9_-]+"$/);
    expect(res.headers["set-cookie"]).toBeUndefined();
    const body = PublicPlansResponse.parse(res.json());
    expect(body.plans.slice(0, 3).map((p) => p.key)).toEqual(["starter", "business", "agency"]);
    expect(body.plans[0]?.prices.monthly).toEqual({ amountCents: 20_000, contactSales: false });
  });

  test("answers 304 to a matching If-None-Match", async () => {
    const first = await publicPlans();
    const again = await stack.app.inject({
      method: "GET",
      url: "/v1/plans",
      headers: { "if-none-match": String(first.headers.etag) },
    });
    expect(again.statusCode).toBe(304);
    expect(again.body).toBe("");
  });
});

describe("who may touch the catalogue", () => {
  test("a customer gets 403 on every catalogue route", async () => {
    const customer = await signUp(stack.app);
    expect((await customer.get("/v1/admin/plans")).statusCode).toBe(403);
    expect((await customer.get("/v1/admin/plans/starter")).statusCode).toBe(403);
    const created = await customer.send("POST", "/v1/admin/plans", draftBody(uniqueKey()));
    expect(created.statusCode).toBe(403);
    expect(created.json().code).toBe("admin_forbidden");
  });

  test("support has no catalogue access; read-only reads and cannot write", async () => {
    const support = await adminWith("support");
    expect((await support.get("/v1/admin/plans")).statusCode).toBe(403);

    const reader = await adminWith("readonly");
    const list = await reader.get("/v1/admin/plans");
    expect(list.statusCode, list.body).toBe(200);
    const families = AdminPlanList.parse(list.json()).plans;
    expect(families.find((f) => f.key === "starter")?.published?.version).toBeGreaterThanOrEqual(1);
    expect((await reader.send("POST", "/v1/admin/plans", draftBody(uniqueKey()))).statusCode).toBe(403);
    expect((await reader.send("POST", "/v1/admin/plans/starter/draft")).statusCode).toBe(403);
  });
});

describe("the lifecycle over HTTP", () => {
  test("create, edit with If-Match, publish, and the public list follows at once", async () => {
    const billing = await adminWith("billing");
    const key = uniqueKey();

    // Warm the public cache first, so the test proves publishing drops it.
    await publicPlans();

    const created = await billing.send("POST", "/v1/admin/plans", draftBody(key));
    expect(created.statusCode, created.body).toBe(201);
    const draft = AdminPlan.parse(created.json());
    expect(created.headers.etag).toBe(`"${draft.revision}"`);

    const url = `/v1/admin/plans/versions/${draft.id}`;
    const missing = await withRevision(billing, "PUT", url, undefined, { ...draftBody(key), name: "Edited" });
    expect(missing.statusCode).toBe(400);
    const edited = await withRevision(billing, "PUT", url, `"${draft.revision}"`, {
      ...draftBody(key),
      name: "Edited",
    });
    expect(edited.statusCode, edited.body).toBe(200);
    expect(edited.json().name).toBe("Edited");
    const stale = await withRevision(billing, "PUT", url, `"${draft.revision}"`, draftBody(key));
    expect(stale.statusCode).toBe(409);
    expect(stale.json().code).toBe("revision_conflict");

    expect(PublicPlansResponse.parse((await publicPlans()).json()).plans.map((p) => p.key)).not.toContain(key);

    const publish = await withRevision(billing, "POST", `${url}/publish`, String(edited.headers.etag));
    expect(publish.statusCode, publish.body).toBe(200);
    expect(publish.json().status).toBe("published");

    const after = PublicPlansResponse.parse((await publicPlans()).json());
    expect(after.plans.find((p) => p.key === key)).toMatchObject({ name: "Edited", version: 1 });

    const history = AdminPlanHistory.parse((await billing.get(`/v1/admin/plans/${key}`)).json());
    expect(history.versions.map((v) => v.status)).toEqual(["published"]);

    const actions = await stack.db.platform.execute(
      sql`select action, permission from admin_audit_log where actor_user_id = ${billing.userId} order by created_at`,
    );
    expect(actions.rows).toEqual([
      { action: "plan.create", permission: "plans.write" },
      { action: "plan.update", permission: "plans.write" },
      { action: "plan.publish", permission: "plans.publish" },
    ]);
  });

  test("retiring needs a reason and removes the plan from the public list", async () => {
    const billing = await adminWith("billing");
    const key = uniqueKey();
    const draft = AdminPlan.parse((await billing.send("POST", "/v1/admin/plans", draftBody(key))).json());
    await withRevision(billing, "POST", `/v1/admin/plans/versions/${draft.id}/publish`, `"${draft.revision}"`);

    const noReason = await billing.send("POST", `/v1/admin/plans/versions/${draft.id}/retire`, { reason: "" });
    expect(noReason.statusCode).toBe(400);
    const retired = await billing.send("POST", `/v1/admin/plans/versions/${draft.id}/retire`, {
      reason: "Replaced by a bundle.",
    });
    expect(retired.statusCode, retired.body).toBe(200);
    expect(PublicPlansResponse.parse((await publicPlans()).json()).plans.map((p) => p.key)).not.toContain(key);
  });

  test("a price is an amount or contact sales, never both", async () => {
    const billing = await adminWith("billing");
    const res = await billing.send("POST", "/v1/admin/plans", {
      ...draftBody(uniqueKey()),
      prices: { currency: "USD", monthly: { amountCents: 500, contactSales: true }, annual: null },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().code).toBe("validation_failed");
  });

  test("a draft is deleted with its revision; the next version starts from the newest", async () => {
    const billing = await adminWith("billing");
    const key = uniqueKey();
    const v1 = AdminPlan.parse((await billing.send("POST", "/v1/admin/plans", draftBody(key))).json());
    await withRevision(billing, "POST", `/v1/admin/plans/versions/${v1.id}/publish`, `"${v1.revision}"`);

    const next = await billing.send("POST", `/v1/admin/plans/${key}/draft`);
    expect(next.statusCode, next.body).toBe(201);
    const v2 = AdminPlan.parse(next.json());
    expect(v2).toMatchObject({ version: 2, status: "draft", name: "HTTP plan" });
    expect((await billing.send("POST", `/v1/admin/plans/${key}/draft`)).json().code).toBe("plan_draft_exists");

    const deleted = await withRevision(billing, "DELETE", `/v1/admin/plans/versions/${v2.id}`, `"${v2.revision}"`);
    expect(deleted.statusCode).toBe(204);
    expect((await billing.get(`/v1/admin/plans/versions/${v2.id}`)).statusCode).toBe(404);
  });
});
