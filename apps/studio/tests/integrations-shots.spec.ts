import { mkdirSync } from "node:fs";
import { expect, test } from "@playwright/test";
import axe from "axe-core";
import { SCREENSHOT_FIXTURES } from "../../../packages/testing/fixtures/rtl";
import { json, problem, SHOT_TIME, SHOTS_DIR, SIZES, WS } from "./agents-fixtures";
import { mockApi } from "./mock-api";
import { THEMES } from "./screens";

const screen = "integrations";
const base = `/v1/workspaces/${WS}/integrations`;
const selected = process.env["REVIEW_SCREEN"];
const states = ["default", "empty", "loading", "error", "rtl", "connect", "connect-rtl", "rejected"] as const;
const row = {
  id: "int_01m9es2j2qzp9vvvrfg07epa01",
  revision: 0,
  provider: "odoo",
  name: "Sales ERP",
  settings: { url: "https://erp.example.test", database: "sales", login: "builder@example.test" },
  status: "connected",
  statusDetail: null,
  lastCheckedAt: SHOT_TIME.toISOString(),
  createdAt: SHOT_TIME.toISOString(),
  updatedAt: SHOT_TIME.toISOString(),
};

if (!selected || screen.startsWith(selected)) {
  for (const theme of THEMES) {
    for (const [width, height] of SIZES) {
      for (const state of states) {
        const name = `${state}-${theme}-${width}`;
        test(`${screen} ${name}`, async ({ page }) => {
          const rtl = state.endsWith("rtl");
          await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
          await page.addInitScript(
            ([t, r]) => {
              localStorage.setItem("wakeel-studio-theme", t);
              if (r) localStorage.setItem("wakeel-studio-locale", "ar");
            },
            [theme, rtl] as const,
          );
          await page.setViewportSize({ width, height });
          await page.clock.setFixedTime(SHOT_TIME);
          await mockApi(page, rtl ? "rtl" : "default", "typical", "conversation", { integrations: true });
          await page.route(`**${base}*`, async (route) => {
            if (route.request().method() === "POST") {
              expect(route.request().postDataJSON()).toMatchObject({ provider: "odoo", apiKey: "fixture-key" });
              return json(route, 422, {
                ...problem,
                status: 422,
                code: "integration_credentials_rejected",
                title: "Odoo did not accept these details",
                fix: "Check the database, login and API key.",
              });
            }
            if (state === "loading") return;
            if (state === "error") return json(route, 500, problem);
            const rows =
              state === "rtl"
                ? SCREENSHOT_FIXTURES.map(({ text }, index) => ({
                    ...row,
                    id: `int_01m9es2j2qzp9vvvrfg07epa0${index + 1}`,
                    name: text.slice(0, 80),
                  }))
                : state === "empty"
                  ? []
                  : [row];
            return json(route, 200, { data: rows, nextCursor: null });
          });
          await page.goto(`/w/${WS}/settings/integrations`);
          const connect = page.getByRole("button", { name: /^(Connect|اربط)$/ });
          await expect(connect).toBeVisible();
          if (state !== "loading") await page.waitForLoadState("networkidle");
          if (state === "error") await expect(page.getByText(problem.title)).toBeVisible();
          if (state === "default") await expect(page.getByText(row.name)).toBeVisible();
          if (state === "connect" || state === "connect-rtl" || state === "rejected") {
            await connect.click();
            const dialog = page.getByRole("dialog");
            await expect(dialog).toHaveCSS("opacity", "1");
            if (state === "rejected") {
              await dialog.getByLabel("Odoo address").fill(row.settings.url);
              await dialog.getByLabel("Database").fill(row.settings.database);
              await dialog.getByLabel("Login").fill(row.settings.login);
              await dialog.getByLabel("API key").fill("fixture-key");
              await dialog.getByRole("button", { name: "Connect" }).click();
              await expect(dialog.getByText("Odoo did not accept these details")).toBeVisible();
            }
          }
          await page.evaluate(() => document.fonts.ready);
          mkdirSync(`${SHOTS_DIR}/${screen}`, { recursive: true });
          await page.screenshot({ path: `${SHOTS_DIR}/${screen}/${name}.png` });
          await expect(page).toHaveScreenshot(`${screen}/${name}.png`);
          await page.addScriptTag({ content: axe.source });
          const violations = await page.evaluate(async () => {
            const { axe: engine } = window as unknown as { axe: Pick<typeof axe, "run"> };
            const result = await engine.run({ runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] });
            return result.violations
              .filter(({ impact }) => impact === "serious" || impact === "critical")
              .map(({ id, nodes }) => ({ id, selectors: nodes.map(({ target }) => target) }));
          });
          expect(violations).toEqual([]);
        });
      }
    }
  }
}
