import { readdirSync, readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { logoSrc } from "./Logo";

/**
 * On wakeelk.org the public site and the Studio share one address, and the Caddyfile hands the site's
 * paths over before it looks at the Studio's files. A folder of ours with the same name is never served.
 */
const sitePaths = /@site path (.+)/.exec(readFileSync("Caddyfile", "utf8"))?.[1]?.split(" ") ?? [];

test("no public folder of the Studio has a name the public site owns", () => {
  expect(sitePaths).toContain("/logos/*");
  for (const name of readdirSync("public")) expect(sitePaths, name).not.toContain(`/${name}/*`);
});

test("logos are read from the Studio's own folder", () => {
  const folder = logoSrc("odoo").split("/").at(-2) ?? "";
  expect(readdirSync("public")).toContain(folder);
});
