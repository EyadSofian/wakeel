import { mkdirSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import { BOT, json, mockAgents, SHOT_TIME, SHOTS_DIR, SIZES, WS } from "./agents-fixtures";
import { say } from "./say";
import { THEMES } from "./screens";

const path = `/v1/workspaces/${WS}/workspace-cards`;
const definition = {
  label: "البحث في Catalogue",
  tool: {
    kind: "http",
    method: "GET",
    name: "course_lookup",
    description: "اعثر على دورات BIM في الكتالوج",
    url: "https://catalogue.example.com/courses",
    input: {
      type: "object",
      properties: { catalogue: { type: "string", description: "اسم الكتالوج" } },
      required: ["catalogue"],
    },
  },
  output: { type: "object", properties: { title: { type: "string" } }, required: ["title"] },
  settings: ["catalogue"],
};
const published = {
  id: "wcard_01m9es2j2qzp9vvvrfg07epa01",
  version: 1,
  publishedAt: SHOT_TIME.toISOString(),
  definition,
};

async function openTab(page: Page, tab: "library" | "developer") {
  const button = page.getByRole("button", { name: await say(page, `cards.${tab}`), exact: true });
  if (!(await button.isVisible())) {
    await page.getByRole("button", { name: await say(page, "build.panel.addComponent"), exact: true }).click();
  }
  await button.click();
}

test("creates, tests and publishes an HTTP card, then attaches a configured version", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mockAgents(page, "default");
  let added = false;
  await page.route(`**${path}`, async (route) => {
    if (route.request().method() === "POST") {
      const { fixture } = route.request().postDataJSON();
      expect(fixture.definition.settings).toEqual(["catalogue"]);
      expect(fixture.input.catalogue).toBe("دورات BIM");
      added = true;
      return json(route, 201, { ...published, definition: fixture.definition });
    }
    return json(route, 200, { data: added ? [published] : [], next: null });
  });
  await page.route(`**${path}/test`, (route) => json(route, 200, { passed: true }));
  await page.goto(`/w/${WS}/b/${BOT}`);
  await openTab(page, "developer");
  await page.getByRole("button", { name: "Create card", exact: true }).click();
  const modal = page.getByRole("dialog");
  await modal.getByLabel("Card name").fill(definition.label);
  await modal.getByLabel("Tool name").fill(definition.tool.name);
  await modal.getByLabel("When to use this card").fill(definition.tool.description);
  await modal.getByLabel("Endpoint URL").fill(definition.tool.url);
  await modal.getByRole("button", { name: "Schemas", exact: true }).click();
  await modal.getByLabel("Input schema").fill(JSON.stringify(definition.tool.input));
  await modal.getByLabel("Output schema").fill(JSON.stringify(definition.output));
  await modal.getByRole("checkbox", { name: "catalogue", exact: true }).check();
  await modal.getByRole("button", { name: "Sample data", exact: true }).click();
  await modal.getByLabel("Sample inputs").fill('{"catalogue":"دورات BIM"}');
  await modal.getByLabel("Sample output").fill('{"title":"أساسيات BIM"}');
  await expect(modal.getByRole("button", { name: "Publish to workspace" })).toBeDisabled();
  await modal.getByRole("button", { name: "Test", exact: true }).click();
  await expect(modal.getByRole("status")).toHaveText("The sample inputs and output match the card schemas.");
  await modal.getByRole("button", { name: "Publish to workspace" }).click();
  await expect(modal).toHaveCount(0);
  const search = page.getByRole("searchbox", { name: "Search workspace cards" });
  await search.fill("غير موجود");
  await expect(page.getByText("No cards match your search.")).toBeVisible();
  await search.fill("دورات BIM");
  await page.getByRole("button", { name: /البحث في Catalogue/ }).click();
  await modal.getByLabel("catalogue").fill("مسار BIM");
  await modal.getByRole("button", { name: "Add card", exact: true }).click();
  await expect(page.locator(".react-flow__node").getByText(definition.label, { exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await page.locator("body").click({ position: { x: 550, y: 45 } });
  await page.keyboard.press("Control+z");
  await expect(page.locator(".react-flow__node").getByText(definition.label, { exact: true })).toHaveCount(0);
  await page.keyboard.press("Control+Shift+z");
  await expect(page.locator(".react-flow__node").getByText(definition.label, { exact: true })).toBeVisible();
});

test("pins one MCP tool and requires approval before publishing", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mockAgents(page, "default");
  const pin = {
    name: "catalogue_read",
    title: "Catalogue lookup",
    description: "Search courses",
    hash: "a".repeat(64),
    inputSchema: definition.tool.input,
  };
  await page.route(`**/v1/workspaces/${WS}/bots/${BOT}/agent/mcp/tools`, (route) =>
    json(route, 200, { server: { name: "Catalogue", version: "1" }, tools: [pin] }),
  );
  await page.route(`**${path}/test`, (route) => {
    expect(route.request().postDataJSON().definition.tool).toMatchObject({
      kind: "mcp",
      allow: [pin.name],
      pinned: [pin],
      approval: "always",
    });
    return json(route, 200, { passed: true });
  });
  await page.route(`**${path}`, (route) => json(route, 200, { data: [], next: null }));
  await page.goto(`/w/${WS}/b/${BOT}`);
  await openTab(page, "developer");
  await page.getByRole("button", { name: "Create card", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Card name").fill("Catalogue MCP");
  await dialog.getByLabel("Tool name").fill("course_catalogue");
  await dialog.getByLabel("When to use this card").fill("Find courses in the course catalogue");
  await dialog.getByLabel("Connection type").selectOption("mcp");
  await dialog.getByLabel("Endpoint URL").fill("https://catalogue.example.com/mcp");
  await dialog.getByRole("button", { name: await say(page, "inspector.mcp.load"), exact: true }).click();
  await dialog.getByLabel("Select an MCP tool").selectOption(pin.name);
  await expect(dialog.getByText("Requires approval", { exact: true })).toBeVisible();
  await dialog.getByRole("button", { name: "Sample data", exact: true }).click();
  await dialog.getByLabel("Sample inputs").fill('{"catalogue":"مسار BIM"}');
  await dialog.getByRole("button", { name: "Test", exact: true }).click();
  await expect(dialog.getByRole("button", { name: "Publish to workspace" })).toBeEnabled();
});

for (const theme of THEMES)
  for (const [width, height] of SIZES) {
    for (const state of [
      "library",
      "rtl",
      "developer",
      "attach-rtl",
      "empty",
      "loading",
      "error",
      "focus",
      "long",
    ] as const) {
      test(`workspace-cards ${state}-${theme}-${width}`, async ({ page }) => {
        test.skip(Boolean(process.env["REVIEW_SCREEN"] && process.env["REVIEW_SCREEN"] !== "workspace-cards"));
        await page.setViewportSize({ width, height });
        await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
        await page.addInitScript(
          ({ theme, state }) => {
            localStorage.setItem("wakeel-studio-theme", theme);
            if (state === "rtl" || state === "attach-rtl") localStorage.setItem("wakeel-studio-locale", "ar");
          },
          { theme, state },
        );
        await page.clock.setFixedTime(SHOT_TIME);
        await mockAgents(page, "default");
        await page.route(`**${path}`, (route) => {
          if (state === "loading") return;
          if (state === "error")
            return json(route, 500, { code: "internal_error", title: "This request failed", fix: "Try again." });
          const card =
            state === "long"
              ? {
                  ...published,
                  definition: {
                    ...definition,
                    label: "البحث في Catalogue للدورات الهندسية والتدريب المهني المتقدم",
                    tool: {
                      ...definition.tool,
                      description:
                        "اعثر على دورات BIM والبرامج الهندسية المتقدمة عبر كتالوج مساحة العمل، وابحث باسم الدورة أو التخصص أو المدينة.",
                    },
                  },
                }
              : published;
          return json(route, 200, { data: state === "empty" ? [] : [card], next: null });
        });
        await page.goto(`/w/${WS}/b/${BOT}`);
        await page.evaluate(() => document.fonts.ready);
        await openTab(page, state === "developer" ? "developer" : "library");
        if (state === "empty") await expect(page.getByText(await say(page, "cards.empty"))).toBeVisible();
        else if (state === "loading")
          await expect(page.getByRole("status").getByText(await say(page, "cards.loading"))).toBeVisible();
        else if (state === "error") await expect(page.getByRole("alert")).toBeVisible();
        else await expect(page.getByRole("button", { name: /البحث في Catalogue/ })).toBeVisible();
        if (state === "developer") {
          await page.getByRole("button", { name: "Create card", exact: true }).click();
          await expect(page.getByRole("dialog").getByLabel("Card name")).toBeVisible();
        }
        if (state === "attach-rtl") {
          await page.getByRole("button", { name: /البحث في Catalogue/ }).click();
          const dialog = page.getByRole("dialog");
          await dialog.getByLabel("catalogue").fill("مسار BIM");
          await expect(dialog.getByRole("button", { name: await say(page, "cards.add") })).toBeInViewport();
        }
        if (state === "focus") {
          const search = page.getByRole("searchbox", { name: "Search workspace cards" });
          await search.focus();
          await page.keyboard.press("Tab");
          await expect(page.getByRole("button", { name: /البحث في Catalogue/ })).toBeFocused();
        }
        const filename = `${state}-${theme}-${width}.png`;
        const folder = `${SHOTS_DIR}/workspace-cards`;
        mkdirSync(folder, { recursive: true });
        await page.screenshot({ path: `${folder}/${filename}` });
        // The independently panning canvas can round a node by a pixel during viewport
        // fitting. Baseline the actual surface under review and retain the whole-page PNG.
        const surface =
          state === "attach-rtl" || state === "developer"
            ? page.getByRole("dialog")
            : page.locator("#build-start-panel");
        await expect(surface).toHaveScreenshot(`workspace-cards/${filename}`);
      });
    }
  }
