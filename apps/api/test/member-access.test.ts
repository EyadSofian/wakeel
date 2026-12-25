import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { type Browser, type Stack, signUp, startStack } from "./stack";

/** ADR-136: who may open Studio and who may open Desk, held by the API on every route. */
let stack: Stack;
beforeAll(async () => {
  stack = await startStack({ inbox: true });
});
afterAll(async () => {
  await stack?.stop();
});

type Access = "all" | "studio" | "desk";

async function workspace() {
  const owner = await signUp(stack.app);
  const created = await owner.send("POST", "/v1/workspaces", {
    name: "الواحة",
    slug: `ws-${randomBytes(4).toString("hex")}`,
  });
  const ws = created.json().id as string;
  const base = `/v1/workspaces/${ws}`;
  const join = async (role: string, access?: Access, by: Browser = owner) => {
    const member = await signUp(stack.app);
    const inv = await by.send("POST", `${base}/invitations`, {
      email: member.email,
      role,
      ...(access ? { access } : {}),
    });
    expect(inv.statusCode, inv.body).toBe(201);
    const token = new URL(inv.json().acceptUrl).pathname.split("/").pop();
    const accepted = await member.send("POST", "/v1/invitations/accept", { token });
    expect(accepted.statusCode, accepted.body).toBe(200);
    return Object.assign(member, { joined: accepted.json() as { access: Access } });
  };
  const idOf = async (b: Browser) =>
    ((await owner.get(`${base}/members`)).json().data as { id: string; userId: string }[]).find(
      (m) => m.userId === b.userId,
    )?.id;
  return { owner, ws, base, join, idOf };
}

const DESK = ["inbox/threads", "inbox/counts", "contacts", "deals", "tasks", "channels"];
const STUDIO = ["usage", "cards"];

const statuses = async (who: Browser, base: string, paths: readonly string[]) =>
  Promise.all(paths.map(async (p) => [p, (await who.get(`${base}/${p}`)).statusCode]));

describe("a member's access", () => {
  test("an invitation carries it, and members who had none chosen keep both sides", async () => {
    const t = await workspace();
    const both = await t.join("admin");
    const desk = await t.join("admin", "desk");
    expect(both.joined.access).toBe("all");
    expect(desk.joined.access).toBe("desk");
    const list = (await t.owner.get(`${t.base}/members`)).json().data as { userId: string; access: Access }[];
    expect(list.find((m) => m.userId === desk.userId)?.access).toBe("desk");
    expect((await desk.get("/v1/workspaces")).json().data[0].access).toBe("desk");
  });

  test("Desk only: the customers' routes answer and the agents' routes refuse", async () => {
    const t = await workspace();
    const desk = await t.join("admin", "desk");
    for (const [path, status] of await statuses(desk, t.base, DESK)) expect(status, String(path)).toBe(200);
    for (const [path, status] of await statuses(desk, t.base, STUDIO)) expect(status, String(path)).toBe(403);
    expect((await desk.send("POST", `${t.base}/bots`, { name: "x" })).statusCode).toBe(403);
    // Connecting a channel needs the agents' names, and nothing else of theirs.
    expect((await desk.get(`${t.base}/bots`)).statusCode).toBe(200);
    const permissions = (await desk.get(t.base)).json().permissions as string[];
    expect(permissions).toContain("inbox.read");
    expect(permissions).not.toContain("bot.read");
  });

  test("Desk only without channels to manage: the list of agents refuses too", async () => {
    const t = await workspace();
    const staff = await t.join("agent", "desk");
    expect((await staff.get(`${t.base}/bots`)).statusCode).toBe(403);
    expect((await staff.get(`${t.base}/inbox/threads`)).statusCode).toBe(200);
  });

  test("Studio only: the agents' routes answer and every customer route refuses", async () => {
    const t = await workspace();
    const studio = await t.join("builder", "studio");
    expect((await studio.get(`${t.base}/bots`)).statusCode).toBe(200);
    for (const [path, status] of await statuses(studio, t.base, DESK)) expect(status, String(path)).toBe(403);
  });

  test("a change takes effect on the next request and is in the audit log", async () => {
    const t = await workspace();
    const staff = await t.join("agent");
    expect((await staff.get(`${t.base}/bots`)).statusCode).toBe(200);
    const changed = await t.owner.send("PATCH", `${t.base}/members/${await t.idOf(staff)}`, { access: "desk" });
    expect(changed.statusCode, changed.body).toBe(200);
    expect(changed.json()).toMatchObject({ role: "agent", access: "desk" });
    expect((await staff.get(`${t.base}/bots`)).statusCode).toBe(403);
    const log = (await t.owner.get(`${t.base}/audit-log`)).json().data as { action: string; meta: object }[];
    expect(log.find((e) => e.action === "member.access_changed")?.meta).toMatchObject({ from: "all", to: "desk" });
  });

  test("an admin of one side can neither open the other for themselves nor hand it out", async () => {
    const t = await workspace();
    const desk = await t.join("admin", "desk");
    const viewer = await t.join("viewer", "desk");
    const patch = (id: string | undefined, body: object) => desk.send("PATCH", `${t.base}/members/${id}`, body);
    expect((await patch(await t.idOf(desk), { access: "all" })).statusCode).toBe(403);
    expect((await patch(await t.idOf(viewer), { access: "studio" })).statusCode).toBe(403);
    const invite = (access: Access) =>
      desk.send("POST", `${t.base}/invitations`, {
        email: `${randomBytes(4).toString("hex")}@example.test`,
        role: "viewer",
        access,
      });
    expect((await invite("all")).statusCode).toBe(403);
    expect((await invite("desk")).statusCode).toBe(201);
    // An API key is no way around it: it carries only what its creator holds.
    const key = await desk.send("POST", `${t.base}/api-keys`, { name: "k", scopes: ["bot.read"] });
    expect(key.statusCode).toBe(400);
  });

  test("an owner keeps both sides, and someone made owner gets them back", async () => {
    const t = await workspace();
    const admin = await t.join("admin", "desk");
    const id = await t.idOf(admin);
    expect(
      (await t.owner.send("PATCH", `${t.base}/members/${await t.idOf(t.owner)}`, { access: "desk" })).statusCode,
    ).toBe(403);
    const promoted = await t.owner.send("PATCH", `${t.base}/members/${id}`, { role: "owner" });
    expect(promoted.json()).toMatchObject({ role: "owner", access: "all" });
    expect((await t.owner.send("PATCH", `${t.base}/members/${id}`, { access: "studio" })).statusCode).toBe(403);
    expect((await t.owner.send("PATCH", `${t.base}/members/${id}`, {})).statusCode).toBe(400);
  });

  test("access in one workspace says nothing about another", async () => {
    const a = await workspace();
    const b = await workspace();
    const staff = await a.join("agent", "desk");
    expect((await staff.get(`${b.base}/inbox/threads`)).statusCode).toBe(404);
    const foreign = await b.owner.send("PATCH", `${b.base}/members/${await a.idOf(staff)}`, { access: "all" });
    expect(foreign.statusCode).toBe(404);
  });
});
