import { defineConfig, devices } from "@playwright/test";

/**
 * `pnpm e2e` (CLAUDE.md §5): the Studio against the real api on the dev stack. Needs `pnpm dev:infra`,
 * `pnpm db:migrate` and a `.env`; starts the api and the Studio dev server itself if they are not
 * already running. Not part of `pnpm check`.
 */
/*
 * The api port and the Studio URL can be overridden, because the defaults are not always free: on
 * a machine where another project already holds 3000, the Studio dev proxy forwards /v1 to that
 * project and every auth test fails in a way that looks like a Wakeelk bug. It is not one, and an
 * afternoon was lost to it once.
 */
const API_PORT = process.env["E2E_API_PORT"] ?? "3000";
const STUDIO_URL = process.env["E2E_STUDIO_URL"] ?? "http://127.0.0.1:5173";

export default defineConfig({
  testDir: "./e2e",
  testMatch: /.*\.e2e\.ts/,
  outputDir: "./test-results/e2e",
  forbidOnly: !!process.env["CI"],
  reporter: [["list"]],
  use: { ...devices["Desktop Chrome"], baseURL: STUDIO_URL, viewport: { width: 1440, height: 900 } },
  webServer: [
    // Test-only egress stand-in and webhook receiver (ADR-030 §5): the Connections test sends to it.
    {
      command: "node --import tsx --env-file=../../.env e2e/egress-stand-in.ts",
      url: "http://127.0.0.1:4498/health",
      reuseExistingServer: true,
      timeout: 30_000,
    },
    {
      // EGRESS_URL set here wins over the .env file: the api's test event goes to the stand-in.
      command: `EGRESS_URL=http://127.0.0.1:4498 PORT=${API_PORT} node --import tsx --env-file=../../.env ../api/src/main.ts`,
      url: `http://127.0.0.1:${API_PORT}/health/live`,
      reuseExistingServer: true,
      timeout: 60_000,
    },
    {
      command: `STUDIO_API_URL=http://127.0.0.1:${API_PORT} pnpm exec vite --port ${new URL(STUDIO_URL).port} --strictPort`,
      url: `${STUDIO_URL}/sign-in`,
      reuseExistingServer: true,
      timeout: 60_000,
    },
  ],
});
