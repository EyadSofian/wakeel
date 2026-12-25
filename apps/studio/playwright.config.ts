import { defineConfig, devices } from "@playwright/test";

/**
 * Screenshot and motion review (design system §8). Not part of `pnpm check`: run through
 * `pnpm studio:shots` and `pnpm studio:motion`, which build the Studio and serve it with vite preview.
 */
export default defineConfig({
  testDir: "./tests",
  testMatch: /.*\.spec\.ts/,
  outputDir: "./test-results",
  snapshotPathTemplate: "{testDir}/__baselines__/{arg}{ext}",
  fullyParallel: true,
  // Leave CPU headroom for Vite and the local runtime during visual reviews.
  workers: 2,
  forbidOnly: !!process.env["CI"],
  reporter: [["list"]],
  expect: { toHaveScreenshot: { maxDiffPixelRatio: 0.001, animations: "disabled" } },
  use: {
    ...devices["Desktop Chrome"],
    baseURL: "http://127.0.0.1:4173",
    deviceScaleFactor: 2,
  },
  projects: [
    {
      name: "shots",
      testMatch: /(shots|content|agents-shots|web-chat-shots)\.spec\.ts/,
      use: { contextOptions: { reducedMotion: "reduce" } },
    },
    {
      name: "motion",
      testMatch:
        /motion(-models|-dashboard|-build|-auth|-navigation|-notch|-rail|-layout|-integrations|-connector-run)?\.spec\.ts/,
    },
    // Flows on the mock API that need no dev stack: trace playback of a recorded turn (task 6.9).
    {
      name: "flows",
      testMatch: /(knowledge|tables|deals-board|deal-sheet|inbox-thread|inbox-files|web-chat|sides)\.spec\.ts/,
      use: { deviceScaleFactor: 1 },
    },
    // Canvas performance budget (design system §5.1), `pnpm studio:perf`. Device scale 1: a
    // mid-range laptop, not a retina review shot.
    { name: "perf", testMatch: /perf\.spec\.ts/, use: { deviceScaleFactor: 1 } },
    // Streamed reply smoothness (ADR-091), `pnpm studio:stream`: what the test chat shows per frame.
    { name: "stream", testMatch: /stream-timing\.spec\.ts/, use: { deviceScaleFactor: 1 } },
  ],
  webServer: {
    // The review build keeps the component gallery, which production leaves out (router.tsx).
    command: "VITE_STUDIO_REVIEW=true pnpm exec vite build && pnpm exec vite preview",
    url: "http://127.0.0.1:4173/__gallery",
    reuseExistingServer: !process.env["CI"],
    timeout: 120_000,
  },
});
