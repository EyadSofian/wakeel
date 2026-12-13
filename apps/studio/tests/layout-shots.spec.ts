import { mkdirSync } from "node:fs";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { BOT, mockAgents, SHOT_TIME, SHOTS_DIR, SPEC, WS } from "./agents-fixtures";
import { say } from "./say";
import { THEMES } from "./screens";
import { readyForShot } from "./settle";

/**
 * ADR-101, the agent page's room (Eyad, 2026-12-13: "two sidebars open at once"): the column folds
 * on Build and Test and gives the person's own choice back on leaving; every pane there has a drag
 * handle that mirrors in Arabic, answers the keyboard, folds when dragged away, and keeps its size
 * for the person; and the shots of a folded, unfolded and resized page.
 */

/** The mock session's person: pane sizes are kept under their own key. */
const OWNER = "usr_01m7a256m0a13warwhczsjhx9a";
const paneKey = (pane: string) => `wakeel-pane:${OWNER}:${pane}`;

async function open(
  page: Page,
  route: string,
  opts: {
    theme?: "light" | "dark";
    rtl?: boolean;
    collapsed?: boolean;
    seed?: Record<string, string>;
    size?: [number, number];
  } = {},
) {
  const theme = opts.theme ?? "light";
  await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
  await page.addInitScript(
    ([t, c, r, seed]) => {
      // Seeded once: a reload keeps whatever the page itself stored since.
      if (localStorage.getItem("wakeel-p32-seeded")) return;
      localStorage.setItem("wakeel-p32-seeded", "1");
      localStorage.setItem("wakeel-studio-theme", t);
      localStorage.setItem("wakeel-studio-sidebar", c ? "collapsed" : "expanded");
      if (r) localStorage.setItem("wakeel-studio-locale", "ar");
      for (const [k, v] of Object.entries(seed)) localStorage.setItem(k, v);
    },
    [theme, opts.collapsed ?? false, opts.rtl ?? false, opts.seed ?? {}] as const,
  );
  const [width, height] = opts.size ?? [1440, 900];
  await page.setViewportSize({ width, height });
  await mockAgents(page, "default");
  await page.clock.setFixedTime(SHOT_TIME);
  await page.goto(route);
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => document.fonts.ready);
}

const nav = (page: Page) => page.locator(".wk-frame-nav");
const stored = (page: Page, key: string) => page.evaluate((k) => localStorage.getItem(k), key);
const width = async (l: Locator) => (await l.boundingBox())?.width ?? Number.NaN;
const height = async (l: Locator) => (await l.boundingBox())?.height ?? Number.NaN;

/**
 * Drags a handle by (dx, dy) with the mouse, in steps, as a person would. `at` is where along the
 * handle to take hold (a fraction of its length), away from a corner where another handle meets it.
 */
async function drag(page: Page, handle: Locator, dx: number, dy: number, at = 0.5) {
  const box = await handle.boundingBox();
  if (!box) throw new Error("No handle");
  const x = box.x + box.width * (box.width > box.height ? at : 0.5);
  const y = box.y + box.height * (box.width > box.height ? 0.5 : at);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y + dy, { steps: 8 });
  await page.mouse.up();
}

test.describe("the column on the agent's workbench", () => {
  test("folds on Build, unfolds for the visit only, and gives the person's choice back", async ({ page }) => {
    await open(page, `/w/${WS}/b/${BOT}/knowledge`);
    await expect(nav(page)).not.toHaveAttribute("data-collapsed", "true");
    // Into Build from the column: it folds on its own.
    await nav(page).getByRole("link", { name: SPEC.name }).click();
    await expect(page).toHaveURL(new RegExp(`/b/${BOT}$`));
    await expect(nav(page)).toHaveAttribute("data-collapsed", "true");
    // The mark still unfolds it, for this visit.
    await nav(page).locator(".wk-frame-brand__unfold").hover();
    await nav(page).getByRole("button", { name: "Expand the sidebar" }).click();
    await expect(nav(page)).not.toHaveAttribute("data-collapsed", "true");
    expect(await stored(page, "wakeel-studio-sidebar")).toBe("expanded");
    // Folding it again there is also the visit's own.
    await nav(page).getByRole("button", { name: "Collapse the sidebar" }).click();
    await expect(nav(page)).toHaveAttribute("data-collapsed", "true");
    expect(await stored(page, "wakeel-studio-sidebar")).toBe("expanded");
    // Leaving: the person's own choice, untouched.
    await nav(page).getByRole("link", { name: "Knowledge" }).click();
    await expect(page).toHaveURL(/\/knowledge$/);
    await expect(nav(page)).not.toHaveAttribute("data-collapsed", "true");
    // The next visit folds again.
    await nav(page).getByRole("link", { name: SPEC.name }).click();
    await expect(nav(page)).toHaveAttribute("data-collapsed", "true");
  });

  test("a person who keeps the column folded finds it folded before and after", async ({ page }) => {
    await open(page, `/w/${WS}/b/${BOT}/knowledge`, { collapsed: true });
    await expect(nav(page)).toHaveAttribute("data-collapsed", "true");
    await nav(page).getByRole("link", { name: SPEC.name }).click();
    await expect(nav(page)).toHaveAttribute("data-collapsed", "true");
    await nav(page).getByRole("button", { name: "Expand the sidebar" }).click();
    await expect(nav(page)).not.toHaveAttribute("data-collapsed", "true");
    await nav(page).getByRole("link", { name: "Knowledge" }).click();
    await expect(nav(page)).toHaveAttribute("data-collapsed", "true");
    expect(await stored(page, "wakeel-studio-sidebar")).toBe("collapsed");
  });

  test("Test folds it too; Conversations does not", async ({ page }) => {
    await open(page, `/w/${WS}/b/${BOT}/test`);
    await expect(nav(page)).toHaveAttribute("data-collapsed", "true");
    await nav(page).getByRole("link", { name: "Conversations" }).click();
    await expect(nav(page)).not.toHaveAttribute("data-collapsed", "true");
  });
});

test.describe("resizing the panes", () => {
  test("the inspector follows the pointer, keeps its size, and returns on a double-click", async ({ page }) => {
    await open(page, `/w/${WS}/b/${BOT}`);
    const inspector = page.getByRole("complementary", { name: "Inspector" });
    const handle = page.getByRole("separator", { name: await say(page, "inspector.resize") });
    expect(await width(inspector)).toBe(320);
    await drag(page, handle, -100, 0);
    expect(await width(inspector)).toBe(420);
    await expect(handle).toHaveAttribute("aria-valuenow", "420");
    expect(await stored(page, paneKey("build.inspector"))).toBe("420");
    // Past its largest size it stops there.
    await drag(page, handle, -400, 0);
    expect(await width(inspector)).toBe(520);
    await page.reload();
    await page.waitForLoadState("networkidle");
    expect(await width(inspector)).toBe(520);
    await handle.dblclick();
    expect(await width(inspector)).toBe(320);
    expect(await stored(page, paneKey("build.inspector"))).toBe("320");
  });

  test("the keyboard moves a focused handle", async ({ page }) => {
    await open(page, `/w/${WS}/b/${BOT}`);
    const handle = page.getByRole("separator", { name: await say(page, "inspector.resize") });
    await handle.focus();
    await page.keyboard.press("ArrowLeft");
    await expect(handle).toHaveAttribute("aria-valuenow", "336");
    await page.keyboard.press("Shift+ArrowLeft");
    await expect(handle).toHaveAttribute("aria-valuenow", "400");
    await page.keyboard.press("ArrowRight");
    await expect(handle).toHaveAttribute("aria-valuenow", "384");
    await page.keyboard.press("End");
    await expect(handle).toHaveAttribute("aria-valuenow", "520");
    await page.keyboard.press("Home");
    await expect(handle).toHaveAttribute("aria-valuenow", "280");
    await page.keyboard.press("Enter");
    await expect(handle).toHaveAttribute("aria-valuenow", "320");
    expect(await stored(page, paneKey("build.inspector"))).toBe("320");
  });

  test("in Arabic the handles mirror, for the pointer and the arrows", async ({ page }) => {
    await open(page, `/w/${WS}/b/${BOT}`, { rtl: true });
    const inspector = page.locator("#agent-inspector");
    const handle = inspector.getByRole("separator");
    // The inspector is on the left: its handle is on its right edge, and moving it right widens it.
    await drag(page, handle, 100, 0);
    expect(await width(inspector)).toBe(420);
    await handle.focus();
    await page.keyboard.press("ArrowRight");
    await expect(handle).toHaveAttribute("aria-valuenow", "436");
    // The components panel is on the right: moving its handle left widens it.
    const panel = page.locator("#build-start-panel");
    await drag(page, panel.getByRole("separator"), -60, 0);
    expect(await width(panel)).toBe(332);
  });

  test("the test panel heightens, folds when dragged away, and opens at its old height", async ({ page }) => {
    await open(page, `/w/${WS}/b/${BOT}`);
    const dock = page.locator("#build-dock");
    const handle = page.getByRole("separator", { name: "Resize the test panel" });
    expect(await height(dock)).toBe(256);
    await drag(page, handle, 0, -104);
    expect(await height(dock)).toBe(360);
    // Well below its smallest height it folds to its bar when let go.
    await drag(page, handle, 0, 330);
    await expect(page.getByRole("button", { name: "Show the test chat" })).toBeVisible();
    await page.getByRole("button", { name: "Show the test chat" }).click();
    expect(await height(dock)).toBe(360);
  });

  test("the components panel closes when dragged away, and the trace column widens", async ({ page }) => {
    await open(page, `/w/${WS}/b/${BOT}`);
    const trace = page.locator("#build-trace");
    await drag(page, trace.getByRole("separator"), -88, 0);
    expect(await width(trace)).toBe(360);
    const panel = page.getByRole("complementary", { name: "Add component" });
    await expect(panel).toBeVisible();
    await drag(page, panel.getByRole("separator"), -300, 0);
    await expect(panel).toHaveCount(0);
  });

  test("on Test the run widens and the graph heightens", async ({ page }) => {
    await open(page, `/w/${WS}/b/${BOT}/test`);
    const run = page.getByRole("complementary", { name: "Live run" });
    const graph = page.locator("#test-graph");
    expect(await width(run)).toBe(520);
    await drag(page, page.getByRole("separator", { name: "Resize the live run" }), -80, 0, 0.8);
    expect(await width(run)).toBe(600);
    await drag(page, page.getByRole("separator", { name: await say(page, "build.test.resizeGraph") }), 0, -120);
    expect(await height(graph)).toBe(300);
  });

  test("a narrow window gives the canvas its room back before anything breaks", async ({ page }) => {
    await open(page, `/w/${WS}/b/${BOT}`, {
      size: [1280, 800],
      seed: { [paneKey("build.inspector")]: "520", [paneKey("build.components")]: "440" },
    });
    await page.getByRole("button", { name: "Add component", exact: true }).click();
    const canvas = page.locator(".wk-build-canvas");
    expect(await width(canvas)).toBeGreaterThanOrEqual(240);
    // Nothing spills sideways.
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(1280);
  });
});

/** Every pane widened or heightened, so the review sees the page at sizes a person chose. */
const RESIZED = {
  [paneKey("build.components")]: "360",
  [paneKey("build.inspector")]: "440",
  [paneKey("build.dock")]: "340",
  [paneKey("build.trace")]: "340",
  [paneKey("test.run")]: "600",
  [paneKey("test.graph")]: "300",
};

for (const theme of THEMES)
  for (const dir of ["ltr", "rtl"] as const) {
    const rtl = dir === "rtl";
    const shoot = async (page: Page, name: string) => {
      mkdirSync(`${SHOTS_DIR}/layout`, { recursive: true });
      await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)));
      await readyForShot(page);
      await page.screenshot({ path: `${SHOTS_DIR}/layout/${name}.png` });
      await expect(page).toHaveScreenshot(`layout/${name}.png`);
    };

    test(`layout build-folded-${dir}-${theme}`, async ({ page }) => {
      await open(page, `/w/${WS}/b/${BOT}`, { theme, rtl });
      await expect(nav(page)).toHaveAttribute("data-collapsed", "true");
      await shoot(page, `build-folded-${dir}-${theme}`);
    });

    test(`layout build-unfolded-${dir}-${theme}`, async ({ page }) => {
      await open(page, `/w/${WS}/b/${BOT}`, { theme, rtl });
      await nav(page).locator(".wk-frame-brand__unfold").click();
      await expect(nav(page)).not.toHaveAttribute("data-collapsed", "true");
      await page.mouse.move(720, 450);
      await shoot(page, `build-unfolded-${dir}-${theme}`);
    });

    test(`layout build-resized-${dir}-${theme}`, async ({ page }) => {
      await open(page, `/w/${WS}/b/${BOT}`, { theme, rtl, seed: RESIZED });
      // The handle under the pointer shows the accent line.
      await page.getByRole("separator", { name: await say(page, "inspector.resize") }).hover();
      await shoot(page, `build-resized-${dir}-${theme}`);
    });

    test(`layout test-resized-${dir}-${theme}`, async ({ page }) => {
      await open(page, `/w/${WS}/b/${BOT}/test`, { theme, rtl, seed: RESIZED });
      await page.getByRole("separator", { name: await say(page, "build.test.resizeGraph") }).focus();
      await shoot(page, `test-resized-${dir}-${theme}`);
    });
  }
