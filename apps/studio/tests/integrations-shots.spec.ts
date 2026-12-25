import { mkdirSync } from "node:fs";
import { expect, test } from "@playwright/test";
import axe from "axe-core";
import { SCREENSHOT_FIXTURES } from "../../../packages/testing/fixtures/rtl";
import { json, problem, SHOT_TIME, SHOTS_DIR, SIZES, WS } from "./agents-fixtures";
import { BOT } from "./canvas-fixtures";
import { CHANNELS } from "./inbox-fixtures";
import { mockApi } from "./mock-api";
import { THEMES } from "./screens";

const screen = "integrations";
const base = `/v1/workspaces/${WS}/integrations`;
const selected = process.env["REVIEW_SCREEN"];
const states = [
  "default",
  "empty",
  "loading",
  "error",
  "rtl",
  "connect",
  "connect-rtl",
  "rejected",
  "google",
  "google-rtl",
  "zoho",
  "zoho-rtl",
  "email",
  "email-rtl",
  "database",
  "database-rtl",
  "app",
  "app-rtl",
  "channel",
  "channel-rtl",
  "channel-new",
  "channel-new-rtl",
  "search",
  "no-match",
] as const;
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
const unreachable = {
  ...row,
  id: "int_01m9es2j2qzp9vvvrfg07epa09",
  provider: "database",
  name: "Online shop",
  settings: { engine: "postgres", host: "db.shop.example", port: 5432, database: "shop", username: "wakeelk_reader" },
  status: "error",
  statusDetail: "timeout",
};

if (!selected || screen.startsWith(selected)) {
  for (const provider of ["google_sheets", "zoho_crm"] as const) {
    test(`connects ${provider} from its provider form and renders the saved account`, async ({ page }) => {
      const google = provider === "google_sheets";
      const appName = google ? "Google Sheets" : "Zoho CRM";
      const name = google ? "Course sheets" : "Sales CRM";
      const saved = {
        ...row,
        provider,
        name,
        settings: google ? { accountEmail: "fixture@project.iam.gserviceaccount.com" } : { dataCentre: "eu" },
      };
      let connected = false;
      await mockApi(page, "default", "typical", "conversation", { integrations: true });
      await page.route(`**${base}*`, async (route) => {
        if (route.request().method() === "POST") {
          expect(route.request().postDataJSON()).toMatchObject(
            google
              ? { provider, name, serviceAccountJson: '{"type":"service_account"}' }
              : {
                  provider,
                  name,
                  dataCentre: "eu",
                  clientId: "fixture",
                  clientSecret: "client-secret",
                  refreshToken: "refresh-token",
                },
          );
          connected = true;
          return json(route, 201, saved);
        }
        return json(route, 200, { data: connected ? [saved] : [], nextCursor: null, outboundAddress: null });
      });
      await page.goto(`/w/${WS}/settings/integrations`);
      await page.getByRole("article", { name: appName }).getByRole("button", { name: "Connect" }).click();
      const dialog = page.getByRole("dialog");
      await dialog.getByLabel("Name", { exact: true }).fill(name);
      if (google) {
        await dialog.locator('input[type="file"]').setInputFiles({
          name: "fixture.json",
          mimeType: "application/json",
          buffer: Buffer.from('{"type":"service_account"}'),
        });
      } else {
        await dialog.getByLabel("Data centre").selectOption("eu");
        await dialog.getByLabel("Client ID").fill("fixture");
        await dialog.getByLabel("Client secret").fill("client-secret");
        await dialog.getByLabel("Refresh token").fill("refresh-token");
      }
      await dialog.getByRole("button", { name: "Connect", exact: true }).click();
      await expect(dialog).toBeHidden();
      await page.getByRole("row").filter({ hasText: name }).click();
      const sheet = page.getByRole("dialog", { name });
      await expect(sheet).toContainText(google ? "fixture@project.iam.gserviceaccount.com" : "eu");
      await expect(page.locator("body")).not.toContainText(/client-secret|refresh-token|service_account/);
    });
  }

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
                  : [row, unreachable];
            return json(route, 200, { data: rows, nextCursor: null, outboundAddress: "203.0.113.10" });
          });
          await page.route(`**/v1/workspaces/${WS}/channels`, (route) => {
            if (state === "loading") return;
            const [first, ...others] = CHANNELS;
            const data = state === "empty" || state === "error" ? [] : [{ ...first, botId: BOT }, ...others];
            return json(route, 200, { data, nextCursor: null });
          });
          await page.goto(`/w/${WS}/settings/integrations`);
          const odoo = page.getByRole("article", { name: rtl ? "أودو" : "Odoo", exact: true });
          const connect = odoo.getByRole("button", { name: /^(Connect|ربط)$/ });
          await expect(connect).toBeVisible();
          if (state !== "loading") await page.waitForLoadState("networkidle");
          if (state === "error") await expect(page.getByText(problem.title)).toBeVisible();
          if (state === "default") await expect(page.getByText(row.name)).toBeVisible();
          if (
            state.startsWith("connect") ||
            state === "rejected" ||
            state.startsWith("google") ||
            state.startsWith("zoho") ||
            state.startsWith("email") ||
            state.startsWith("database") ||
            state.startsWith("channel-new")
          ) {
            const app = state.startsWith("google")
              ? page.getByRole("article", { name: rtl ? "جداول Google" : "Google Sheets" })
              : state.startsWith("zoho")
                ? page.getByRole("article", { name: rtl ? "زوهو CRM" : "Zoho CRM" })
                : state.startsWith("email")
                  ? page.getByRole("article", { name: rtl ? "البريد الإلكتروني" : "E-mail", exact: true })
                  : state.startsWith("database")
                    ? page.getByRole("article", { name: rtl ? "قاعدة بيانات" : "Database", exact: true })
                    : state.startsWith("channel-new")
                      ? page.getByRole("article", { name: rtl ? "محادثة الموقع" : "Website chat" })
                      : odoo;
            await app.getByRole("button", { name: /^(Connect|ربط)$/ }).click();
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
          if (state === "app" || state === "app-rtl" || state === "channel" || state === "channel-rtl") {
            await page
              .getByRole("row")
              .filter({ hasText: state.startsWith("app") ? unreachable.name : CHANNELS[0]?.name })
              .first()
              .click();
            await expect(page.getByRole("dialog")).toHaveCSS("opacity", "1");
          }
          if (state === "search" || state === "no-match") {
            await page.getByRole("searchbox").fill(state === "search" ? "sales" : "SAP");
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
