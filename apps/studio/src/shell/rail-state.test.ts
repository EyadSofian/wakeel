import { describe, expect, test } from "vitest";
import { crossWorkbench, isWorkbench, type RailState, railCollapsed, toggleRail } from "./rail-state";

/** ADR-098: the column folds on the agent's workbench and gives the person's own choice back after. */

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

const expanded: RailState = { preference: false, visit: null };
const folded: RailState = { preference: true, visit: null };

describe("what the column shows", () => {
  test("off the workbench, the person's own choice", () => {
    expect(railCollapsed(expanded, false)).toBe(false);
    expect(railCollapsed(folded, false)).toBe(true);
  });

  test("on the workbench, folded, whatever the person chose elsewhere", () => {
    expect(railCollapsed(expanded, true)).toBe(true);
    expect(railCollapsed(folded, true)).toBe(true);
  });

  test("a visit's own choice is ignored off the workbench", () => {
    expect(railCollapsed({ preference: false, visit: true }, false)).toBe(false);
    expect(railCollapsed({ preference: true, visit: false }, false)).toBe(true);
  });
});

describe("the toggle", () => {
  test("on the workbench, unfolding lasts for the visit and never touches the saved choice", () => {
    const after = toggleRail(folded, true);
    expect(after).toEqual({ preference: true, visit: false });
    expect(railCollapsed(after, true)).toBe(false);
    // Folding it again in the same visit.
    expect(railCollapsed(toggleRail(after, true), true)).toBe(true);
    expect(toggleRail(after, true).preference).toBe(true);
  });

  test("off the workbench, it changes the saved choice", () => {
    expect(toggleRail(expanded, false)).toEqual({ preference: true, visit: null });
    expect(toggleRail(folded, false)).toEqual({ preference: false, visit: null });
  });
});

describe("a whole round trip", () => {
  test("expanded at home → folded on Build → unfolded there → home expanded → Build folded again", () => {
    let state = expanded;
    expect(railCollapsed(state, false)).toBe(false); // the agents page
    state = crossWorkbench(state);
    expect(railCollapsed(state, true)).toBe(true); // Build folds the column on its own
    state = toggleRail(state, true);
    expect(railCollapsed(state, true)).toBe(false); // hover the mark, click: unfolded for this visit
    expect(railCollapsed(state, true)).toBe(false); // Build → Test keeps the visit
    state = crossWorkbench(state);
    expect(railCollapsed(state, false)).toBe(false); // Knowledge: the person's own choice
    expect(state).toEqual(expanded);
    state = crossWorkbench(state);
    expect(railCollapsed(state, true)).toBe(true); // the next visit folds again
  });

  test("a person who keeps the column folded finds it folded everywhere, before and after", () => {
    let state = folded;
    state = toggleRail(crossWorkbench(state), true);
    expect(railCollapsed(state, true)).toBe(false);
    state = crossWorkbench(state);
    expect(railCollapsed(state, false)).toBe(true);
  });

  test("crossing with nothing to forget changes nothing", () => {
    expect(crossWorkbench(expanded)).toBe(expanded);
  });
});
