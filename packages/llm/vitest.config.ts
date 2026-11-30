import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // The usage test starts a Postgres container; under `pnpm check` it often took more than the
    // default 10 s while other packages started theirs, and failed the run.
    hookTimeout: 180_000,
  },
});
