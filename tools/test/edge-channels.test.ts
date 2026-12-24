import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";

/**
 * ADR-114 and ADR-125: the web chat script, its picture, its share page and the providers' webhooks
 * are addressed on API_PUBLIC_URL (`wakeelk.org`) and on `api.wakeelk.org`, and the channels service
 * serves them. The rule for `wakeelk.org` was once made on the server only, and the next release
 * removed it: visitors got the Studio's page instead of the script, with status 200.
 */
const caddyfile = readFileSync(new URL("../../infra/hostinger/Caddyfile", import.meta.url), "utf8");

const siteBlock = (name: string): string => {
  const start = caddyfile.indexOf(`\n${name} {\n`);
  if (start < 0) throw new Error(`No site block for ${name}`);
  return caddyfile.slice(start, caddyfile.indexOf("\n}\n", start));
};

describe("edge routing for channels", () => {
  test.each(["wakeelk.org", "api.wakeelk.org"])("%s sends chat and webhook paths to the channels service", (name) => {
    const block = siteBlock(name);
    expect(block).toMatch(/@channels path \/hooks\/\* \/chat\/\*/);
    expect(block).toMatch(/handle @channels \{\s*reverse_proxy channels:4800\s*\}/);
  });
});
