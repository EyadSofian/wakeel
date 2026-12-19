/**
 * `pnpm bundle:budget` (ADR-102 §2). Builds the Studio and the Back Office for production, reads
 * Vite's manifest, and fails when what a browser must download before the first screen grows past
 * its budget. Run by `pnpm check`.
 *
 *   node tools/bundle-budget.ts              build both apps, print every chunk, check the budgets
 *   node tools/bundle-budget.ts --no-build   measure the existing dist/ folders
 *   node tools/bundle-budget.ts --json       print the measurements as JSON (for before/after notes)
 *
 * Sizes are gzip at zlib's default level, which is what a CDN typically serves; Vite's own report
 * may differ by a few hundred bytes.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { stripVTControlCharacters } from "node:util";
import { gzipSync } from "node:zlib";

const KB = 1024;

/**
 * The budgets ADR-102 sets, a few percent above what was measured when they were set, so growth is
 * noticed while it is small. Raising one is a design change: amend the ADR in the same PR. The
 * Studio's first load is above the 150 KB goal; ADR-102 §2 says what is left and how it comes down.
 */
export const BUDGETS = {
  studio: { firstLoadJs: 197 * KB, largestLazyJs: 80 * KB, css: 50 * KB },
  "back-office": { firstLoadJs: 135 * KB, largestLazyJs: 80 * KB, css: 40 * KB },
} as const satisfies Record<string, Budget>;

export type AppName = keyof typeof BUDGETS;

export interface Budget {
  /** The entry chunk and every chunk it imports statically, gzip. */
  firstLoadJs: number;
  /** The largest chunk loaded later (a route or a heavy dependency), gzip. */
  largestLazyJs: number;
  /** All CSS the entry pulls in, gzip. */
  css: number;
}

/** The parts of a Vite manifest entry this tool reads. */
export interface ManifestChunk {
  file: string;
  isEntry?: boolean;
  imports?: string[];
  dynamicImports?: string[];
  css?: string[];
}

export type Manifest = Record<string, ManifestChunk>;

export interface ChunkSize {
  file: string;
  raw: number;
  gzip: number;
  firstLoad: boolean;
}

export interface Measurement {
  app: AppName;
  chunks: ChunkSize[];
  firstLoadJs: number;
  largestLazy: ChunkSize | undefined;
  css: number;
}

/**
 * The files a browser fetches before the first render: the entry and the closure of its static
 * imports. Dynamic imports are left out; they are what code-splitting is for.
 */
export function firstLoadFiles(manifest: Manifest): { js: Set<string>; css: Set<string> } {
  const entries = Object.entries(manifest).filter(([, chunk]) => chunk.isEntry === true);
  if (entries.length !== 1) throw new Error(`Expected one entry in the manifest, found ${entries.length}.`);
  const js = new Set<string>();
  const css = new Set<string>();
  const visit = (key: string) => {
    const chunk = manifest[key];
    if (chunk === undefined) throw new Error(`The manifest has no chunk ${key}.`);
    if (js.has(chunk.file)) return;
    js.add(chunk.file);
    for (const sheet of chunk.css ?? []) css.add(sheet);
    for (const next of chunk.imports ?? []) visit(next);
  };
  const [entryKey] = entries[0] as [string, ManifestChunk];
  visit(entryKey);
  return { js, css };
}

/** What is over budget, in words a build log can show. Empty when everything fits. */
export function overBudget(
  m: Pick<Measurement, "app" | "firstLoadJs" | "largestLazy" | "css">,
  budget: Budget,
): string[] {
  const out: string[] = [];
  const kb = (n: number) => `${(n / KB).toFixed(1)} KB`;
  if (m.firstLoadJs > budget.firstLoadJs) {
    out.push(`${m.app}: first-load JS is ${kb(m.firstLoadJs)} gzip; the budget is ${kb(budget.firstLoadJs)}.`);
  }
  if (m.largestLazy !== undefined && m.largestLazy.gzip > budget.largestLazyJs) {
    out.push(
      `${m.app}: ${m.largestLazy.file} is ${kb(m.largestLazy.gzip)} gzip; a lazy chunk's budget is ${kb(budget.largestLazyJs)}.`,
    );
  }
  if (m.css > budget.css) out.push(`${m.app}: CSS is ${kb(m.css)} gzip; the budget is ${kb(budget.css)}.`);
  return out;
}

/** A module both imported and lazily imported stays in the static chunk; Rolldown warns, we fail. */
export function ineffectiveDynamicImports(buildLog: string): string[] {
  return buildLog
    .split("\n")
    .filter((line) => line.includes("INEFFECTIVE_DYNAMIC_IMPORT"))
    .map((line) => stripVTControlCharacters(line).trim());
}

function measure(app: AppName, dist: string): Measurement {
  const manifestPath = join(dist, ".vite", "manifest.json");
  if (!existsSync(manifestPath)) throw new Error(`${manifestPath} is missing; build with --manifest.`);
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as Manifest;
  const first = firstLoadFiles(manifest);
  const files = new Set<string>();
  for (const chunk of Object.values(manifest)) {
    if (chunk.file.endsWith(".js")) files.add(chunk.file);
  }
  const size = (file: string) => {
    const bytes = readFileSync(join(dist, file));
    return { raw: bytes.length, gzip: gzipSync(bytes).length };
  };
  const chunks: ChunkSize[] = [...files]
    .map((file) => ({ file, ...size(file), firstLoad: first.js.has(file) }))
    .sort((a, b) => b.gzip - a.gzip);
  const lazy = chunks.filter((c) => !c.firstLoad);
  return {
    app,
    chunks,
    firstLoadJs: chunks.filter((c) => c.firstLoad).reduce((sum, c) => sum + c.gzip, 0),
    largestLazy: lazy[0],
    css: [...first.css].reduce((sum, file) => sum + size(file).gzip, 0),
  };
}

function build(app: AppName, root: string): string {
  const result = spawnSync("pnpm", ["exec", "vite", "build", "--manifest"], {
    cwd: join(root, "apps", app),
    encoding: "utf8",
    env: { ...process.env, FORCE_COLOR: "0" },
  });
  const log = `${result.stdout}\n${result.stderr}`;
  if (result.status !== 0) throw new Error(`vite build failed for ${app}:\n${log}`);
  return log;
}

function main(): void {
  const args = new Set(process.argv.slice(2));
  const root = fileURLToPath(new URL("..", import.meta.url));
  const failures: string[] = [];
  const results: Measurement[] = [];
  for (const app of Object.keys(BUDGETS) as AppName[]) {
    if (!args.has("--no-build")) {
      for (const warning of ineffectiveDynamicImports(build(app, root))) failures.push(`${app}: ${warning}`);
    }
    const m = measure(app, join(root, "apps", app, "dist"));
    results.push(m);
    failures.push(...overBudget(m, BUDGETS[app]));
  }
  if (args.has("--json")) {
    process.stdout.write(`${JSON.stringify(results, null, 2)}\n`);
  } else {
    for (const m of results) {
      const kb = (n: number) => (n / KB).toFixed(1).padStart(7);
      process.stdout.write(`\n${m.app}\n${"   raw KB".padStart(9)} ${"gzip KB".padStart(7)}  chunk\n`);
      for (const c of m.chunks.slice(0, 15)) {
        process.stdout.write(`${kb(c.raw).padStart(9)} ${kb(c.gzip)}  ${c.firstLoad ? "* " : "  "}${c.file}\n`);
      }
      if (m.chunks.length > 15) process.stdout.write(`          … ${m.chunks.length - 15} smaller chunks\n`);
      const b = BUDGETS[m.app];
      process.stdout.write(
        `first-load JS ${kb(m.firstLoadJs)} / ${kb(b.firstLoadJs)} KB · largest lazy ${kb(m.largestLazy?.gzip ?? 0)} / ${kb(b.largestLazyJs)} KB · CSS ${kb(m.css)} / ${kb(b.css)} KB  (* = first load)\n`,
      );
    }
  }
  if (failures.length > 0) {
    process.stderr.write(`\nBundle budget failed (ADR-102 §2):\n${failures.map((f) => `  - ${f}`).join("\n")}\n`);
    process.exit(1);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
