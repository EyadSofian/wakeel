import { readFileSync } from "node:fs";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test } from "vitest";
import { PANES } from "../src/components/panes";
import { paneStyle, ResizeHandle } from "../src/components/Resizer";
import {
  clampSize,
  collapseThreshold,
  dragTo,
  growth,
  KEY_STEP,
  KEY_STEP_LARGE,
  keyTo,
  type PaneSpec,
  paneKey,
  readSize,
} from "../src/components/resize-model";

/** ADR-101: the resizable panes of the agent page. */

const spec: PaneSpec = { initial: 300, min: 200, max: 500, collapsible: true };

describe("growth mirrors with the page", () => {
  test.each([
    // edge, dx, dy, rtl, expected growth
    ["inline-end", 40, 0, false, 40],
    ["inline-end", 40, 0, true, -40],
    ["inline-start", 40, 0, false, -40],
    ["inline-start", 40, 0, true, 40],
    ["block-start", 0, 40, false, -40],
    ["block-start", 0, 40, true, -40],
    ["block-end", 0, 40, false, 40],
    ["block-end", 0, 40, true, 40],
  ] as const)("%s by (%i, %i), rtl %s grows by %i", (edge, dx, dy, rtl, expected) => {
    expect(growth(edge, dx, dy, rtl)).toBe(expected);
  });

  test("a width handle ignores vertical movement and a height handle horizontal", () => {
    expect(growth("inline-end", 0, 80, false)).toBe(0);
    expect(growth("block-start", 80, 0, false)).toBe(-0);
  });
});

describe("dragging", () => {
  test("stays inside the bounds and rounds to whole pixels", () => {
    expect(dragTo(300, { dx: 1000, dy: 0 }, "inline-end", false, spec)).toEqual({ size: 500, collapse: false });
    expect(dragTo(300, { dx: -60, dy: 0 }, "inline-end", false, spec)).toEqual({ size: 240, collapse: false });
    expect(dragTo(300, { dx: 10.6, dy: 0 }, "inline-end", false, spec).size).toBe(311);
  });

  test("in Arabic, dragging the start panel's handle left widens it", () => {
    expect(dragTo(300, { dx: -80, dy: 0 }, "inline-end", true, spec).size).toBe(380);
  });

  test("a collapsible pane folds only well below its minimum", () => {
    const edge = 300 - spec.min; // pointer travel to the minimum
    expect(dragTo(300, { dx: -edge, dy: 0 }, "inline-end", false, spec).collapse).toBe(false);
    expect(dragTo(300, { dx: -(edge + collapseThreshold(spec) - 1), dy: 0 }, "inline-end", false, spec).collapse).toBe(
      false,
    );
    const folded = dragTo(300, { dx: -(edge + collapseThreshold(spec) + 1), dy: 0 }, "inline-end", false, spec);
    expect(folded).toEqual({ size: 200, collapse: true });
  });

  test("a pane that cannot fold never does", () => {
    const fixed = { ...spec, collapsible: false };
    expect(dragTo(300, { dx: -900, dy: 0 }, "inline-end", false, fixed)).toEqual({ size: 200, collapse: false });
  });
});

describe("the keyboard", () => {
  test("arrows move the handle the way they point, mirrored in Arabic", () => {
    // The inspector's handle is on its start edge: moving it left (in English) widens it.
    expect(keyTo(300, "ArrowLeft", false, "inline-start", false, spec)).toBe(300 + KEY_STEP);
    expect(keyTo(300, "ArrowRight", false, "inline-start", false, spec)).toBe(300 - KEY_STEP);
    expect(keyTo(300, "ArrowLeft", false, "inline-start", true, spec)).toBe(300 - KEY_STEP);
    expect(keyTo(300, "ArrowRight", true, "inline-end", false, spec)).toBe(300 + KEY_STEP_LARGE);
  });

  test("a height handle takes Up and Down, not Left and Right", () => {
    expect(keyTo(300, "ArrowUp", false, "block-start", false, spec)).toBe(300 + KEY_STEP);
    expect(keyTo(300, "ArrowDown", false, "block-end", false, spec)).toBe(300 + KEY_STEP);
    expect(keyTo(300, "ArrowLeft", false, "block-start", false, spec)).toBeNull();
    expect(keyTo(300, "ArrowUp", false, "inline-start", false, spec)).toBeNull();
  });

  test("Home, End and Enter; other keys are not the handle's", () => {
    expect(keyTo(300, "Home", false, "inline-end", false, spec)).toBe(200);
    expect(keyTo(300, "End", false, "inline-end", false, spec)).toBe(500);
    expect(keyTo(450, "Enter", false, "inline-end", false, spec)).toBe(300);
    expect(keyTo(300, "a", false, "inline-end", false, spec)).toBeNull();
    expect(keyTo(495, "ArrowRight", true, "inline-end", false, spec)).toBe(500);
  });
});

describe("persistence", () => {
  test("a stored size is read back inside the bounds", () => {
    expect(readSize("420", spec)).toBe(420);
    expect(readSize("9999", spec)).toBe(500);
    expect(readSize("12", spec)).toBe(200);
  });

  test("a missing or corrupt value falls back to the starting size", () => {
    expect(readSize(null, spec)).toBe(300);
    expect(readSize(undefined, spec)).toBe(300);
    expect(readSize("", spec)).toBe(300);
    expect(readSize("wide", spec)).toBe(300);
    expect(readSize("NaN", spec)).toBe(300);
    expect(clampSize(Number.NaN, spec)).toBe(200);
  });

  test("each person has their own key", () => {
    expect(paneKey("build.inspector", "usr_1")).toBe("wakeel-pane:usr_1:build.inspector");
    expect(paneKey("build.inspector", "usr_2")).not.toBe(paneKey("build.inspector", "usr_1"));
    expect(paneKey("build.inspector")).toBe("wakeel-pane:build.inspector");
  });
});

describe("the agent page's panes", () => {
  const css = readFileSync(new URL("../src/tokens.css", import.meta.url), "utf8");
  const token = (name: string) => {
    const match = css.match(new RegExp(`--${name}: (\\d+)px;`));
    if (!match?.[1]) throw new Error(`no --${name}`);
    return Number(match[1]);
  };

  test("each starts at its token's size", () => {
    expect(PANES.components.initial).toBe(token("size-resource-panel"));
    expect(PANES.architect.initial).toBe(token("size-inspector"));
    expect(PANES.inspector.initial).toBe(token("size-inspector-min"));
    expect(PANES.inspector.max).toBe(token("size-inspector-max"));
    expect(PANES.dock.initial).toBe(token("size-dock"));
    expect(PANES.trace.initial).toBe(token("size-resource-panel"));
    expect(PANES.run.initial).toBe(token("size-inspector-max"));
    expect(PANES.runGraph.initial).toBe(token("size-picker-height"));
    expect(PANES.appViews.initial).toBe(token("size-pane-views"));
    expect(PANES.appList.initial).toBe(token("size-pane-list"));
    expect(PANES.appContext.initial).toBe(token("size-pane-context"));
  });

  test("every pane starts inside its own bounds", () => {
    for (const pane of Object.values(PANES)) {
      expect(pane.min).toBeLessThanOrEqual(pane.initial);
      expect(pane.initial).toBeLessThanOrEqual(pane.max);
    }
  });

  test("at 1280 with the rail folded, the widest start panel and inspector leave the canvas its room", () => {
    const content = 1280 - token("size-frame-rail-collapsed");
    expect(content - PANES.components.max - PANES.inspector.max).toBeGreaterThanOrEqual(token("size-canvas-min"));
  });
});

describe("the handle's markup", () => {
  test("is a focusable window splitter with its value and bounds", () => {
    const html = renderToStaticMarkup(
      h(ResizeHandle, {
        edge: "inline-start",
        size: 320,
        spec: PANES.inspector,
        label: "Resize the inspector",
        controls: "agent-inspector",
        onResize: () => undefined,
        onCommit: () => undefined,
      }),
    );
    expect(html).toContain('role="separator"');
    expect(html).toContain('tabindex="0"');
    expect(html).toContain('aria-orientation="vertical"');
    expect(html).toContain('aria-valuenow="320"');
    expect(html).toContain('aria-valuemin="280"');
    expect(html).toContain('aria-valuemax="520"');
    expect(html).toContain('aria-controls="agent-inspector"');
    expect(html).toContain('aria-label="Resize the inspector"');
  });

  test("a height handle is a horizontal separator", () => {
    const html = renderToStaticMarkup(
      h(ResizeHandle, {
        edge: "block-start",
        size: 256,
        spec: PANES.dock,
        label: "Resize the test panel",
        onResize: () => undefined,
        onCommit: () => undefined,
      }),
    );
    expect(html).toContain('aria-orientation="horizontal"');
  });

  test("the pane's size and minimum are custom properties, not colour or spacing", () => {
    expect(paneStyle(320, PANES.inspector)).toEqual({ "--wk-pane-size": "320px", "--wk-pane-min": "280px" });
  });

  test("the stylesheet draws the handle from tokens, with the accent on hover, focus and drag", () => {
    const sheet = readFileSync(new URL("../src/dashboard.css", import.meta.url), "utf8");
    const block = sheet.slice(sheet.indexOf(".wk-resize {"), sheet.indexOf("/* A collapsible pane"));
    expect(block).toContain(".wk-resize:is(:hover, :focus-visible, [data-dragging])::before");
    expect(block).toContain("background: var(--accent);");
    expect(block).not.toMatch(/box-shadow|gradient/);
  });
});
