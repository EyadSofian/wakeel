import { describe, expect, test } from "vitest";
import { navGroups, phoneRows } from "./nav-groups";

/** ADR-125 and ADR-135: the column shows one side and one level at a time, in short labelled groups. */

const rows = (groups: ReturnType<typeof navGroups>) => groups.flatMap((g) => g.rows);

describe("Studio's column", () => {
  const groups = navGroups({ side: "build", inAgent: false, agencyMissing: false });

  test("has the agents, then the workspace, and nothing of the customers' side", () => {
    expect(groups.map((g) => g.rows.map((r) => r.to))).toEqual([
      ["/w/$workspaceId", "/w/$workspaceId/usage"],
      [
        "/w/$workspaceId/agency",
        "/w/$workspaceId/settings/integrations",
        "/w/$workspaceId/settings/members",
        "/w/$workspaceId/settings/general",
      ],
    ]);
  });

  test("leaves Workspaces out when the api has no agencies", () => {
    const without = navGroups({ side: "build", inAgent: false, agencyMissing: true });
    expect(rows(without).some((r) => r.to === "/w/$workspaceId/agency")).toBe(false);
  });
});

describe("Desk's column", () => {
  const groups = navGroups({ side: "serve", inAgent: false, agencyMissing: false });

  test("has the day's work first, then sales, then the workspace", () => {
    expect(groups.map((g) => g.labelKey ?? null)).toEqual([null, "workspace.nav.sales", "workspace.nav.workspace"]);
    expect(groups.map((g) => g.rows.map((r) => r.to))).toEqual([
      ["/w/$workspaceId/inbox", "/w/$workspaceId/tickets", "/w/$workspaceId/tasks", "/w/$workspaceId/contacts"],
      ["/w/$workspaceId/deals", "/w/$workspaceId/pipelines"],
      ["/w/$workspaceId/settings/integrations", "/w/$workspaceId/settings/members", "/w/$workspaceId/settings/general"],
    ]);
  });

  test("shows no agent page", () => {
    expect(rows(groups).some((r) => r.to === "/w/$workspaceId" || r.to.includes("/b/$botId"))).toBe(false);
  });
});

describe("what a member may open", () => {
  test("Integrations shows to whoever manages channels or apps, not only to both", () => {
    for (const permission of ["integration.read", "inbox.manage_channels"]) {
      const groups = navGroups({ side: "build", inAgent: false, agencyMissing: true, permissions: [permission] });
      expect(rows(groups).map((r) => r.to)).toContain("/w/$workspaceId/settings/integrations");
    }
  });

  const gated = {
    build: ["/w/$workspaceId/usage", "/w/$workspaceId/settings/integrations", "/w/$workspaceId/settings/general"],
    serve: ["/w/$workspaceId/settings/integrations", "/w/$workspaceId/pipelines", "/w/$workspaceId/settings/general"],
  };
  const tos = (side: "build" | "serve", permissions?: string[]) =>
    rows(navGroups({ side, inAgent: false, agencyMissing: false, permissions })).map((r) => r.to);

  test.each(["build", "serve"] as const)("staff do not see the %s pages that would refuse them", (side) => {
    const staff = ["workspace.read", "member.read", "bot.read", "inbox.read", "inbox.reply", "crm.read", "task.read"];
    for (const to of gated[side]) expect(tos(side, staff)).not.toContain(to);
    expect(tos(side, staff).length).toBeGreaterThan(0);
  });

  test("a group with nothing left to show goes with its label", () => {
    const groups = navGroups({ side: "serve", inAgent: false, agencyMissing: false, permissions: ["inbox.read"] });
    expect(groups.map((g) => g.labelKey ?? null)).toEqual([null, "workspace.nav.workspace"]);
  });

  test.each(["build", "serve"] as const)(
    "a manager sees them on %s, and so does everyone until the permissions are known",
    (side) => {
      const manager = ["inbox.manage_channels", "crm.configure", "usage.read", "workspace.update"];
      for (const permissions of [manager, undefined])
        expect(tos(side, permissions)).toEqual(expect.arrayContaining(gated[side]));
    },
  );
});

describe("the agent column", () => {
  const groups = navGroups({ side: "build", inAgent: true, agencyMissing: false });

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
    const row = navGroups({ side: "build", inAgent: true, agencyMissing: false })
      .flatMap((g) => g.rows)
      .find((r) => r.to === "/w/$workspaceId/b/$botId/web-chat");
    expect(row?.children?.map((c) => c.tab)).toEqual(["identity", "appearance", "popups", "deploy"]);
  });
});

describe("every column", () => {
  test.each([
    ["build", true],
    ["build", false],
    ["serve", false],
  ] as const)("%s, agent open %s: no group holds more than four rows, every row has an icon", (side, inAgent) => {
    const groups = navGroups({ side, inAgent, agencyMissing: false });
    for (const g of groups) expect(g.rows.length).toBeLessThanOrEqual(4);
    for (const r of rows(groups)) expect(r.icon).toBeTruthy();
    const tos = rows(groups).map((r) => r.to);
    expect(new Set(tos).size).toBe(tos.length);
  });
});

describe("a phone's bar (ADR-141)", () => {
  const bar = (side: "build" | "serve", inAgent = false) =>
    phoneRows(navGroups({ side, inAgent, agencyMissing: false })).map((r) => r.to);

  test("carries the day's work in Desk", () => {
    expect(bar("serve")).toEqual([
      "/w/$workspaceId/inbox",
      "/w/$workspaceId/tickets",
      "/w/$workspaceId/tasks",
      "/w/$workspaceId/contacts",
    ]);
  });

  test("carries the agents, then what they cost and connect to, in Studio", () => {
    expect(bar("build")).toEqual([
      "/w/$workspaceId",
      "/w/$workspaceId/usage",
      "/w/$workspaceId/settings/integrations",
      "/w/$workspaceId/settings/members",
    ]);
  });

  test("keeps the way back first inside an agent", () => {
    expect(bar("build", true)).toEqual([
      "/w/$workspaceId",
      "/w/$workspaceId/b/$botId",
      "/w/$workspaceId/b/$botId/knowledge",
      "/w/$workspaceId/b/$botId/runs",
    ]);
  });
});
