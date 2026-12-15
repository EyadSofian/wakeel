import { describe, expect, test } from "vitest";
import { isWorkbench } from "./rail-state";

/** ADR-101: which pages are the agent's workbench. The fold rules are tested in @wakeel/ui (rail.test.ts). */

describe("the workbench", () => {
  test.each([
    ["/w/ws_1/b/bot_1", true],
    ["/w/ws_1/b/bot_1/", true],
    ["/w/ws_1/b/bot_1/test", true],
    ["/w/ws_1/b/bot_1/knowledge", false],
    ["/w/ws_1/b/bot_1/runs", false],
    ["/w/ws_1/b/bot_1/connections/con_1", false],
    ["/w/ws_1", false],
    ["/w/ws_1/new-agent", false],
    ["/account/security", false],
  ])("%s is the workbench: %s", (path, expected) => {
    expect(isWorkbench(path)).toBe(expected);
  });
});
