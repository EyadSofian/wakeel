import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";

/**
 * Security audit F-04: the Studio's and Back Office's Content-Security-Policy (apps/studio/Caddyfile).
 * Reads the files themselves, so the policy cannot drift from the pages it protects.
 */

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
const caddyfile = read("apps/studio/Caddyfile");
const policy = /\(studio_csp\)\s*\{\s*header\s+\S+\s+"([^"]+)"/.exec(caddyfile)?.[1] ?? "";
const directive = (name: string) =>
  policy
    .split(";")
    .map((d) => d.trim())
    .find((d) => d.startsWith(`${name} `));

const inlineScripts = (html: string) => [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1] ?? "");
const hash = (code: string) => `'sha256-${createHash("sha256").update(code, "utf8").digest("base64")}'`;

describe("the Studio's Content-Security-Policy", () => {
  test("only our own scripts run: no inline or eval allowance", () => {
    const scripts = directive("script-src") ?? "";
    expect(scripts.startsWith("script-src 'self'")).toBe(true);
    expect(scripts).not.toContain("'unsafe-inline'");
    expect(scripts).not.toContain("'unsafe-eval'");
    expect(scripts).not.toMatch(/\shttps?:/);
  });

  test.each(["apps/studio/index.html", "apps/back-office/index.html"])(
    "every inline script of %s is allowed by its hash",
    (page) => {
      const scripts = inlineScripts(read(page));
      expect(scripts.length).toBeGreaterThan(0);
      for (const code of scripts) expect(directive("script-src")).toContain(hash(code));
    },
  );

  test("plugins, base and framing are shut, and violations are reported", () => {
    expect(directive("object-src")).toBe("object-src 'none'");
    expect(directive("base-uri")).toBe("base-uri 'none'");
    expect(directive("frame-ancestors")).toBe("frame-ancestors 'none'");
    expect(directive("default-src")).toBe("default-src 'self'");
    expect(directive("report-uri")).toBe("report-uri /v1/csp-reports");
  });

  test("it covers the Studio and the Back Office, not the public site", () => {
    const blocks = caddyfile.split(/\n\t(?=handle)/);
    const imports = (start: string) => blocks.find((b) => b.startsWith(start))?.includes("import studio_csp");
    expect(imports("handle_path /admin/*")).toBe(true);
    expect(imports("handle @signedInRoot")).toBe(true);
    expect(imports("handle {")).toBe(true);
    expect(imports("handle @site")).toBe(false);
  });

  test("the edge sends HSTS for every subdomain", () => {
    expect(read("infra/hostinger/Caddyfile")).toContain(
      'Strict-Transport-Security "max-age=31536000; includeSubDomains"',
    );
  });
});
