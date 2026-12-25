import { defineConfig, devices } from "@playwright/test";

/**
 * Back Office screenshot review (design system §8, ADR-092) and flows. Not part of `pnpm check`: run
 * through `pnpm back-office:shots` and `pnpm back-office:flows`, which build the app and serve it with
 * vite preview on a mock api (`tests/mock-api.ts`, and the stateful `tests/flow-api.ts` for flows).
 */
const PORT = Number(process.env["BACK_OFFICE_SHOTS_PORT"] ?? 4184);

export default defineConfig({
  testDir: "./tests",
  testMatch: /.*\.spec\.ts/,
  outputDir: "./test-results",
  snapshotPathTemplate: "{testDir}/__baselines__/{arg}{ext}",
  fullyParallel: true,
  workers: 2,
  forbidOnly: !!process.env["CI"],
  reporter: [["list"]],
  expect: { toHaveScreenshot: { maxDiffPixelRatio: 0.001, animations: "disabled" } },
  use: {
    ...devices["Desktop Chrome"],
    baseURL: `http://127.0.0.1:${PORT}`,
    deviceScaleFactor: 2,
    contextOptions: { reducedMotion: "reduce" },
  },
  webServer: {
    command: `pnpm exec vite build --outDir node_modules/.shots-dist && pnpm exec vite preview --outDir node_modules/.shots-dist --port ${PORT} --strictPort`,
    url: `http://127.0.0.1:${PORT}/admin/`,
    reuseExistingServer: !process.env["CI"],
    timeout: 120_000,
  },
});
