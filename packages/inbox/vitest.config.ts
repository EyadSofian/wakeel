import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // The store tests start a Postgres container; a cold machine can take a minute to pull it.
    hookTimeout: 180_000,
    testTimeout: 30_000,
    coverage: {
      provider: "v8",
      // The pure rules. The store and the pipeline are integration code: they are tested against real
      // Postgres (test/store.test.ts, test/pipeline.test.ts), where line coverage is not the measure.
      include: ["src/*.ts"],
      exclude: ["src/index.ts"],
      // CLAUDE.md §7: inbox rules are table-tested like the engine.
      thresholds: { lines: 90, branches: 85, functions: 90, statements: 90 },
    },
  },
});
