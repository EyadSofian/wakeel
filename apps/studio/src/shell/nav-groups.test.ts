import { describe, expect, test } from "vitest";
import { navGroups } from "./nav-groups";

/** ADR-125: the column shows one level at a time, in short labelled groups. */

const rows = (groups: ReturnType<typeof navGroups>) => groups.flatMap((g) => g.rows);

describe("the workspace column", () => {
  const groups = navGroups({ inAgent: false, agencyMissing: false });

  test("groups the pages by what they are for", () => {
    expect(groups.map((g) => g.labelKey ?? null)).toEqual([
      null,
      "workspace.nav.customers",
      "workspace.nav.sales",
      "workspace.nav.workspace",
    ]);
  });

  test("shows no agent page", () => {
    expect(rows(groups).some((r) => r.to.includes("/b/$botId"))).toBe(false);
  });

  test("keeps Agents and Inbox first", () => {
    expect(groups[0]?.rows.map((r) => r.to)).toEqual(["/w/$workspaceId", "/w/$workspaceId/inbox"]);
  });

  test("leaves Workspaces out when the api has no agencies", () => {
    const without = navGroups({ inAgent: false, agencyMissing: true });
    expect(rows(without).some((r) => r.to === "/w/$workspaceId/agency")).toBe(false);
    expect(rows(groups).some((r) => r.to === "/w/$workspaceId/agency")).toBe(true);
  });
});

describe("what a member may open", () => {
  const gated = [
    "/w/$workspaceId/channels",
    "/w/$workspaceId/pipelines",
    "/w/$workspaceId/usage",
    "/w/$workspaceId/settings/general",
  ];

  test("staff do not see the pages that would refuse them", () => {
    const staff = ["workspace.read", "member.read", "bot.read", "inbox.read", "inbox.reply", "crm.read", "task.read"];
    const tos = rows(navGroups({ inAgent: false, agencyMissing: false, permissions: staff })).map((r) => r.to);
    for (const to of gated) expect(tos).not.toContain(to);
    expect(tos).toEqual(expect.arrayContaining(["/w/$workspaceId/inbox", "/w/$workspaceId/deals"]));
  });

  test("a manager sees them, and so does everyone until the permissions are known", () => {
    const manager = ["inbox.manage_channels", "crm.configure", "usage.read", "workspace.update"];
    for (const permissions of [manager, undefined])
      expect(rows(navGroups({ inAgent: false, agencyMissing: false, permissions })).map((r) => r.to)).toEqual(
        expect.arrayContaining(gated),
      );
  });
});

describe("the agent column", () => {
  const groups = navGroups({ inAgent: true, agencyMissing: false });

  test("starts with the way back to every agent", () => {
    expect(groups[0]?.rows[0]).toMatchObject({
      to: "/w/$workspaceId",
      labelKey: "workspace.nav.allAgents",
      back: true,
    });
  });

  test("shows only the open agent's pages after the way back", () => {
    const after = rows(groups).slice(1);
    expect(after.every((r) => r.to.startsWith("/w/$workspaceId/b/$botId"))).toBe(true);
  });

  test("groups them as build, go live and watch, settings last", () => {
    expect(groups.map((g) => g.labelKey ?? null)).toEqual([
      null,
      "workspace.nav.build",
      "workspace.nav.goLive",
      "workspace.nav.watch",
      null,
    ]);
    expect(groups.at(-1)?.rows.map((r) => r.to)).toEqual(["/w/$workspaceId/b/$botId/settings"]);
  });

  test("puts Web chat under going live", () => {
    const live = groups.find((g) => g.labelKey === "workspace.nav.goLive");
    expect(live?.rows.map((r) => r.to)).toContain("/w/$workspaceId/b/$botId/web-chat");
  });
});

describe("web chat's pages", () => {
  test("Web chat opens onto identity, appearance, popups and deploy", () => {
    const row = navGroups({ inAgent: true, agencyMissing: false })
      .flatMap((g) => g.rows)
      .find((r) => r.to === "/w/$workspaceId/b/$botId/web-chat");
    expect(row?.children?.map((c) => c.tab)).toEqual(["identity", "appearance", "popups", "deploy"]);
  });
});

describe("either column", () => {
  test.each([true, false])("agent open %s: no group holds more than four rows, every row has an icon", (inAgent) => {
    const groups = navGroups({ inAgent, agencyMissing: false });
    for (const g of groups) expect(g.rows.length).toBeLessThanOrEqual(4);
    for (const r of rows(groups)) expect(r.icon).toBeTruthy();
    const tos = rows(groups).map((r) => r.to);
    expect(new Set(tos).size).toBe(tos.length);
  });
});
