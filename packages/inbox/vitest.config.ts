import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    coverage: {
      provider: "v8",
      include: ["src/**"],
      // CLAUDE.md §7: inbox rules are table-tested like the engine.
      thresholds: { lines: 90, branches: 85, functions: 90, statements: 90 },
    },
  },
});
