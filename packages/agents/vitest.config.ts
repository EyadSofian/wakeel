import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    coverage: {
      provider: "v8",
      include: ["src/**"],
      // CLAUDE.md §7: agents code keeps at least 90% line coverage.
      // Branches stay lower: many are defensive fallbacks for provider shapes the fakes do not produce.
      thresholds: { lines: 90, branches: 75, functions: 90, statements: 90 },
    },
  },
});
