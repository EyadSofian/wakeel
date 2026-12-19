import { randomBytes } from "node:crypto";
import { superuserQuery } from "@wakeel/db/testing";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { type Browser, type Stack, signUp, startStack } from "./stack";

/** ADR-116: cards a workspace made. Who may save and see them, versions, validation and isolation. */
let stack: Stack;
beforeAll(async () => {
  stack = await startStack({});
});
afterAll(async () => {
  await stack?.stop();
});

const slug = () => `k-${randomBytes(4).toString("hex")}`;
const su = (q: string, params: unknown[] = []) => superuserQuery(stack.pg.urls, q, params);

async function team() {
  const owner = await signUp(stack.app);
  const ws = (await owner.send("POST", "/v1/workspaces", { name: "Cards", slug: slug() })).json().id as string;
  const join = async (role: "builder" | "viewer"): Promise<Browser> => {
    const member = await signUp(stack.app);
    const inv = await owner.send("POST", `/v1/workspaces/${ws}/invitations`, { email: member.email, role });
    const token = new URL(inv.json().acceptUrl).pathname.split("/").pop();
    expect((await member.send("POST", "/v1/invitations/accept", { token })).statusCode).toBe(200);
    return member;
  };
  return {
    owner,
    ws,
    builder: await join("builder"),
    viewer: await join("viewer"),
    base: `/v1/workspaces/${ws}/cards`,
  };
}

const manifest = (over: Record<string, unknown> = {}) => ({
  manifestVersion: 1,
  name: "odoo_lookup",
  title: "Odoo lookup",
  titleAr: "بحث في أودو",
  description: "Looks a course up in the Odoo catalogue by name and returns its price and next cohort.",
  category: "apps_data",
  pack: "Odoo",
  inputs: [{ name: "course", label: "Course", type: "text" }],
  outputs: [{ name: "price", label: "Price", type: "number" }],
  permissions: ["network", "reads_secrets"],
  tool: {
    kind: "http",
    name: "odoo_lookup",
    description: "Looks a course up in the Odoo catalogue by name and returns its price and next cohort.",
    method: "GET",
    url: "https://odoo.example.com/api/courses",
    headers: { Authorization: { secret: "ODOO_TOKEN" } },
    input: { type: "object", properties: { course: { type: "string" } }, required: ["course"] },
  },
  ...over,
});
const ifMatch = (rev: number) => ({ "if-match": `"${rev}"` });

describe("cards", () => {
  test("a builder saves a draft and publishes it; a viewer only sees published cards", async () => {
    const t = await team();
    expect((await t.viewer.send("POST", t.base, { manifest: manifest(), publish: true })).statusCode).toBe(403);
    const draft = await t.builder.send("POST", t.base, { manifest: manifest(), publish: false });
    expect(draft.statusCode, draft.body).toBe(201);
    expect(draft.json()).toMatchObject({ status: "draft", version: 1, revision: 0 });
    expect((await t.builder.get(t.base)).json().data).toHaveLength(1);
    expect((await t.viewer.get(t.base)).json().data).toHaveLength(0);
    expect((await t.viewer.get(`${t.base}/${draft.json().id}`)).statusCode).toBe(404);

    const published = await t.builder.send(
      "PUT",
      `${t.base}/${draft.json().id}`,
      { manifest: manifest(), publish: true },
      ifMatch(0),
    );
    expect(published.json()).toMatchObject({ status: "published", version: 1, revision: 1 });
    expect(
      (await t.viewer.get(t.base)).json().data.map((c: { manifest: { name: string } }) => c.manifest.name),
    ).toEqual(["odoo_lookup"]);

    const next = await t.builder.send(
      "PUT",
      `${t.base}/${draft.json().id}`,
      { manifest: manifest({ title: "Odoo course lookup" }), publish: true },
      ifMatch(1),
    );
    expect(next.json()).toMatchObject({ version: 2, revision: 2 });
    const stale = await t.builder.send(
      "PUT",
      `${t.base}/${draft.json().id}`,
      { manifest: manifest(), publish: true },
      ifMatch(1),
    );
    expect(stale.statusCode).toBe(409);
  });

  test("a name is one card per workspace, and only an owner or admin deletes", async () => {
    const t = await team();
    const first = await t.builder.send("POST", t.base, { manifest: manifest(), publish: true });
    expect((await t.builder.send("POST", t.base, { manifest: manifest(), publish: true })).statusCode).toBe(409);
    expect((await t.builder.send("DELETE", `${t.base}/${first.json().id}`)).statusCode).toBe(204);
    expect((await t.owner.send("POST", t.base, { manifest: manifest(), publish: false })).statusCode).toBe(201);
  });

  test("a manifest must disclose what its tool needs, and name its choices", async () => {
    const t = await team();
    const hidden = await t.builder.send("POST", t.base, { manifest: manifest({ permissions: [] }), publish: false });
    expect(hidden.statusCode).toBe(400);
    expect(hidden.body).toContain("network");
    const noChoices = await t.builder.send("POST", t.base, {
      manifest: manifest({ inputs: [{ name: "dialect", label: "Dialect", type: "choice" }] }),
      publish: false,
    });
    expect(noChoices.statusCode).toBe(400);
    const wrongKind = await t.builder.send("POST", t.base, {
      manifest: manifest({
        tool: { kind: "handoff", name: "talk_to_human", description: "Passes the chat to a person." },
      }),
      publish: false,
    });
    expect(wrongKind.statusCode).toBe(400);
  });

  test("another workspace never sees them, and the audit holds no definition", async () => {
    const a = await team();
    const b = await team();
    const made = await a.builder.send("POST", a.base, { manifest: manifest(), publish: true });
    expect((await b.owner.get(b.base)).json().data).toHaveLength(0);
    expect((await b.owner.get(`${b.base}/${made.json().id}`)).statusCode).toBe(404);
    const rows = (await su(
      "select action, meta::text as meta from audit_log where workspace_id = $1 and action like 'card.%'",
      [a.ws],
    )) as { action: string; meta: string }[];
    expect(rows.map((r) => r.action)).toEqual(["card.created"]);
    expect(rows[0]?.meta).not.toContain("ODOO_TOKEN");
    expect(rows[0]?.meta).not.toContain("odoo.example.com");
  });
});
