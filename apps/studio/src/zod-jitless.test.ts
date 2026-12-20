import { describe, expect, test } from "vitest";

/**
 * Security audit F-04: index.html sets `globalThis.__zod_globalConfig = { jitless: true }` before any
 * bundle loads, so zod never probes for eval under the page's CSP. That relies on zod keeping its
 * config on this global; if an upgrade moves it, this fails rather than every page filing a report.
 */
describe("zod reads its config from the global the page sets", () => {
  test("jitless set on the global before zod loads is zod's config", async () => {
    // This file imports nothing else, so zod is not loaded yet when the global is set: as on the page.
    const holder = globalThis as { __zod_globalConfig?: Record<string, unknown> };
    expect(holder.__zod_globalConfig).toBeUndefined();
    holder.__zod_globalConfig = { jitless: true };
    try {
      const { z } = await import("zod");
      expect(z.config().jitless).toBe(true);
    } finally {
      delete holder.__zod_globalConfig;
    }
  });
});
