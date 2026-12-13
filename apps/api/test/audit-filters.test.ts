import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { type Browser, type Stack, signUp, startStack } from "./stack";

/**
 * ADR-099 §5: the Audit log screen filters by kind of action and by person, server-side, with the
 * same cursor pages as the unfiltered list.
 */
let stack: Stack;

beforeAll(async () => {
  stack = await startStack();
});

afterAll(async () => {
  await stack?.stop();
});

const slug = () => `f-${randomBytes(4).toString("hex")}`;

/** A workspace with entries of several kinds, written by the owner and by an admin. */
async function busyWorkspace() {
  const owner = await signUp(stack.app);
  const ws = (await owner.send("POST", "/v1/workspaces", { name: "Audit", slug: slug() })).json().id as string;
  const admin = await signUp(stack.app);
  const inv = await owner.send("POST", `/v1/workspaces/${ws}/invitations`, { email: admin.email, role: "admin" });
  const token = new URL(inv.json().acceptUrl).pathname.split("/").pop();
  expect((await admin.send("POST", "/v1/invitations/accept", { token })).statusCode).toBe(200);
  for (const name of ["الأول", "الثاني", "الثالث"])
    await admin.send("POST", `/v1/workspaces/${ws}/bots`, { name, slug: slug() });
  const key = await owner.send("POST", `/v1/workspaces/${ws}/api-keys`, { name: "CI", scopes: ["workspace.read"] });
  expect(key.statusCode, key.body).toBe(201);
  const adminId = (await admin.get("/v1/auth/session")).json().user.id as string;
  return { owner, admin, adminId, ws };
}

const actions = (res: { json(): { data: { action: string }[] } }) => res.json().data.map((e) => e.action);

describe("audit log filters", () => {
  test("action= keeps entries whose action starts with any of the given prefixes", async () => {
    const { owner, ws } = await busyWorkspace();
    expect(actions(await owner.get(`/v1/workspaces/${ws}/audit-log?action=bot.`))).toEqual([
      "bot.created",
      "bot.created",
      "bot.created",
    ]);
    const res = await owner.get(`/v1/workspaces/${ws}/audit-log?action=api_key.,member.`);
    expect(actions(res)).toEqual(["api_key.created", "member.joined"]);
  });

  test("actor= keeps one person's entries, and pages with the cursor under the filter", async () => {
    const { owner, adminId, ws } = await busyWorkspace();
    const first = await owner.get(`/v1/workspaces/${ws}/audit-log?actor=${adminId}&limit=2`);
    expect(first.statusCode, first.body).toBe(200);
    expect(first.json().data.every((e: { actor: { id: string } }) => e.actor.id === adminId)).toBe(true);
    expect(first.json().data).toHaveLength(2);
    const next = await owner.get(
      `/v1/workspaces/${ws}/audit-log?actor=${adminId}&limit=2&cursor=${first.json().nextCursor}`,
    );
    expect(actions(next)).toEqual(["bot.created", "member.joined"]);
    expect(next.json().nextCursor).toBeNull();
  });

  test("a malformed filter is a field error, not an empty page", async () => {
    const { owner, ws } = await busyWorkspace();
    expect((await owner.get(`/v1/workspaces/${ws}/audit-log?action=Bot;drop`)).statusCode).toBe(400);
    expect((await owner.get(`/v1/workspaces/${ws}/audit-log?actor=${"x".repeat(300)}`)).statusCode).toBe(400);
  });

  test("filters never reach another workspace's entries", async () => {
    const { owner, adminId } = await busyWorkspace();
    const mine = (await owner.send("POST", "/v1/workspaces", { name: "Other", slug: slug() })).json().id as string;
    expect(actions(await owner.get(`/v1/workspaces/${mine}/audit-log?actor=${adminId}`))).toEqual([]);
  });
});
