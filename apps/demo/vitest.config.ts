import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // The server tests use an in-process fake Bridge; nothing here should take long.
    testTimeout: 10_000,
  },
});
