import { describe, expect, test } from "vitest";
import { navGroups } from "./nav-groups";
import { landingSide, placeOf, rememberPlace, sideOf, sidesOpen } from "./sides";

/** ADR-135: Studio (`build`) and Desk (`serve`), two sides of one workspace. */

const WS = "ws_01m7a256m0a13warwhczsjhx9g";
const at = (path: string) => `/w/${WS}${path}`;

describe("which side a page is on", () => {
  test.each(["/inbox", "/contacts", "/deals", "/tasks", "/tickets", "/pipelines"])("%s is Desk's", (path) => {
    expect(sideOf(at(path))).toBe("serve");
    expect(sideOf(at(`${path}/`))).toBe("serve");
  });

  test.each(["", "/", "/new-agent", "/usage", "/agency", "/b/bot_1", "/b/bot_1/runs", "/b/bot_1/settings"])(
    "%s is Studio's",
    (path) => expect(sideOf(at(path))).toBe("build"),
  );

  test("settings and the team belong to both, so they decide nothing", () => {
    for (const path of ["/settings/general", "/settings/members", "/settings"]) expect(sideOf(at(path))).toBeNull();
  });

  test("an agent's own page is Studio's whatever it is called", () => {
    expect(sideOf(at("/b/inbox"))).toBe("build");
  });

  test("every row of a side's column opens a page of that side, or a shared one", () => {
    for (const side of ["build", "serve"] as const)
      for (const row of navGroups({ side, inAgent: false, agencyMissing: false }).flatMap((g) => g.rows))
        expect([side, null]).toContain(sideOf(row.to.replace("$workspaceId", WS)));
  });
});

describe("where a person lands", () => {
  test("the side they used last wins", () => {
    expect(landingSide("serve", "owner")).toBe("serve");
    expect(landingSide("build", "agent")).toBe("build");
  });

  test("with none yet, staff who answer customers start in Desk and everyone else in Studio", () => {
    expect(landingSide(null, "agent")).toBe("serve");
    for (const role of ["owner", "admin", "builder", "viewer", undefined] as const)
      expect(landingSide(null, role)).toBe("build");
  });
});

describe("which sides a member may open (ADR-136)", () => {
  test("follow what they hold; before that is known, both", () => {
    expect(sidesOpen(undefined)).toEqual(["build", "serve"]);
    expect(sidesOpen(["bot.read", "inbox.read"])).toEqual(["build", "serve"]);
    expect(sidesOpen(["bot.read"])).toEqual(["build"]);
    expect(sidesOpen(["inbox.read", "inbox.manage_channels"])).toEqual(["serve"]);
    expect(sidesOpen(["workspace.read"])).toEqual([]);
  });

  test("the only side a member may open wins over the one used last", () => {
    expect(landingSide("build", "admin", "desk")).toBe("serve");
    expect(landingSide("serve", "agent", "studio")).toBe("build");
    expect(landingSide("serve", "admin", "all")).toBe("serve");
  });
});

describe("where the other side was left", () => {
  test("is that page with its address, per workspace", () => {
    rememberPlace(WS, { pathname: at("/inbox"), search: { thread: "thr_1" } });
    rememberPlace(WS, { pathname: at("/b/bot_1/runs"), search: {} });
    expect(placeOf(WS, "serve")).toEqual({ pathname: at("/inbox"), search: { thread: "thr_1" } });
    expect(placeOf(WS, "build")).toEqual({ pathname: at("/b/bot_1/runs"), search: {} });
    expect(placeOf("ws_other", "serve")).toBeUndefined();
  });

  test("a shared page changes neither side", () => {
    rememberPlace(WS, { pathname: at("/deals"), search: {} });
    rememberPlace(WS, { pathname: at("/settings/general"), search: {} });
    expect(placeOf(WS, "serve")?.pathname).toBe(at("/deals"));
  });

  test("a link that opened a dialog does not open it again", () => {
    rememberPlace(WS, { pathname: at("/inbox"), search: {} });
    rememberPlace(WS, { pathname: at("/settings/integrations"), search: { connect: "whatsapp", agent: "bot_1" } });
    expect(placeOf(WS, "serve")).toEqual({ pathname: at("/inbox"), search: {} });
  });
});
