import { defineConfig, devices } from "@playwright/test";

/**
 * Browser checks for the built site (owner brief §10): routes, overflow, console errors, hero,
 * pricing, menus, directory and reduced motion. Runs against `vite preview` of the pre-rendered build.
 * Not part of `pnpm check` (it needs a browser): run `pnpm --filter @wakeel/marketing e2e`.
 */
export default defineConfig({
  testDir: "./tests",
  testMatch: /.*\.spec\.ts/,
  outputDir: "./test-results",
  fullyParallel: true,
  reporter: [["list"]],
  use: { ...devices["Desktop Chrome"], baseURL: "http://127.0.0.1:4181" },
  webServer: {
    command: "pnpm exec vite preview --host 127.0.0.1 --port 4181 --strictPort",
    url: "http://127.0.0.1:4181/",
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
