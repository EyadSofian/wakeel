import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    hookTimeout: 180_000,
    testTimeout: 30_000,
    coverage: {
      provider: "v8",
      // The pure rules. The store is tested against real Postgres, where line coverage is not the measure.
      include: ["src/*.ts"],
      exclude: ["src/index.ts"],
      thresholds: { lines: 90, branches: 85, functions: 90, statements: 90 },
    },
  },
});
