import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { claims } from "./claims";
import { integrations, logoFor, SHOWCASE } from "./integrations";
import logoManifest from "./logos.json";
import { photos, reviewedPhotos } from "./photos";
import { capturedShots, productShots, SUITE_SHOTS } from "./product-shots";

const app = fileURLToPath(new URL("../..", import.meta.url));
const repo = join(app, "..", "..");
const read = (p: string) => readFileSync(join(repo, p), "utf8");

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : [p];
  });
}

describe("claims registry", () => {
  it("documents every claim id in docs/marketing/feature-claims.md", () => {
    const doc = read("docs/marketing/feature-claims.md");
    for (const c of claims) expect(doc, c.id).toContain(`\`${c.id}\``);
  });
});

describe("integrations", () => {
  it("has unique ids and a known entry for every showcase id", () => {
    const ids = integrations.map((i) => i.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of SHOWCASE) expect(ids).toContain(id);
  });

  it("shows a logo for every showcased brand", () => {
    for (const id of SHOWCASE) {
      const i = integrations.find((x) => x.id === id);
      expect(i && logoFor(i), id).toBeTruthy();
    }
  });

  it("marks only the reference adapter and registry model providers as ready", () => {
    expect(
      integrations
        .filter((i) => i.status === "ready")
        .map((i) => i.id)
        .sort(),
    ).toEqual(["anthropic", "chatwoot", "openai"]);
  });
});

describe("assets", () => {
  it("lists the source and licence of every logo, and every logo file is safe SVG", () => {
    const listed = new Set(logoManifest.map((l) => l.file));
    for (const f of files(join(app, "public", "logos"))) {
      const rel = `/${relative(join(app, "public"), f)}`;
      expect(listed.has(rel), rel).toBe(true);
      const svg = readFileSync(f, "utf8");
      expect(svg, rel).not.toMatch(/<script|\son[a-z]+\s*=|<foreignObject|javascript:/i);
      expect(svg, rel).not.toMatch(/href\s*=\s*"https?:/i);
    }
    for (const l of logoManifest) expect(l.licence.length, l.id).toBeGreaterThan(0);
  });

  it("accounts for every file under public/", () => {
    const known = new Set<string>([
      "/brand/wakeelk-logo.png",
      "/brand/wakeelk-mark.png",
      "/brand/wakeelk-favicon.png",
      "/brand/icon-32.png",
      "/brand/icon-180.png",
      "/brand/icon-512.png",
      ...logoManifest.map((l) => l.file),
      ...Object.values(productShots).flatMap((s) => [s.file, ...(s.ar ? [s.ar.file] : [])]),
      ...SUITE_SHOTS,
      ...Object.values(photos).map((p) => p.file),
    ]);
    for (const f of files(join(app, "public"))) {
      const rel = `/${relative(join(app, "public"), f)}`;
      expect(known.has(rel), `${rel} is not in a manifest`).toBe(true);
    }
  });

  it("has a file for every captured product shot and reviewed photo", () => {
    for (const id of capturedShots) {
      expect(() => statSync(join(app, "public", productShots[id].file)), id).not.toThrow();
      const ar = productShots[id].ar?.file;
      if (ar) expect(() => statSync(join(app, "public", ar)), id).not.toThrow();
    }
    for (const f of SUITE_SHOTS) expect(() => statSync(join(app, "public", f)), f).not.toThrow();
    for (const id of reviewedPhotos) {
      const p = photos[id];
      expect(p, id).toBeDefined();
      if (p) expect(() => statSync(join(app, "public", p.file)), id).not.toThrow();
    }
  });
});
