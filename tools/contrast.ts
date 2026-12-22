/**
 * `pnpm ui:contrast` (design system §2.1): checks every text token against every background token
 * in both themes and fails below the required WCAG contrast ratio.
 *
 *   --text-primary, --text-secondary on any --bg-*   ≥ 4.5:1
 *   --text-tertiary on any --bg-*                    ≥ 3:1
 *
 * Also fails if the two dark blocks in tokens.css (system preference and pinned) differ.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const TOKENS_PATH = fileURLToPath(new URL("../packages/ui/src/tokens.css", import.meta.url));

export type Theme = "light" | "dark";
export type TokenMap = Record<string, string>;

/** Requirements from §2.1. */
export const REQUIREMENTS: { text: string; min: number }[] = [
  { text: "--text-primary", min: 4.5 },
  { text: "--text-secondary", min: 4.5 },
  { text: "--text-tertiary", min: 3 },
];
export const BACKGROUNDS = ["--bg-canvas", "--bg-surface", "--bg-subtle", "--bg-muted"];

const CATEGORIES = ["trigger", "logic", "ai", "tool", "human", "flow"];

/**
 * Fixed pairs (ADR-017): text on the accent fill, accent used as link text, and each node category's
 * icon on its tile and on a node surface (non-text graphics, WCAG 1.4.11, 3:1).
 */
export const PAIRS: { text: string; background: string; min: number }[] = [
  { text: "--text-on-accent", background: "--accent", min: 4.5 },
  { text: "--text-on-accent", background: "--accent-hover", min: 4.5 },
  { text: "--accent-text", background: "--bg-surface", min: 4.5 },
  { text: "--accent-text", background: "--bg-canvas", min: 4.5 },
  { text: "--accent-text", background: "--accent-subtle", min: 4.5 },
  // ADR-092: the dark navigation column, its labels and group headings, and the chart's pills.
  { text: "--frame-rail-text", background: "--frame-rail", min: 4.5 },
  { text: "--frame-rail-text", background: "--frame-rail-hover", min: 4.5 },
  { text: "--frame-rail-text-strong", background: "--frame-rail-card", min: 4.5 },
  { text: "--frame-rail-text-muted", background: "--frame-rail", min: 3 },
  { text: "--chart-pill-ink", background: "--chart-pill", min: 4.5 },
  { text: "--widget-ink-text", background: "--widget-ink", min: 4.5 },
  { text: "--widget-ink-muted", background: "--widget-ink", min: 4.5 },
  { text: "--feature-chip-ink", background: "--feature-chip", min: 4.5 },
  { text: "--dashboard-feature-ink", background: "--dashboard-feature-surface", min: 4.5 },
  // ADR-096: the orange highlight. Ink on the orange surface, orange text on pages and on its tint,
  // and the orange chart line against the card (a graphic, 3:1).
  { text: "--text-on-highlight", background: "--highlight", min: 4.5 },
  { text: "--highlight-text", background: "--bg-surface", min: 4.5 },
  { text: "--highlight-text", background: "--bg-canvas", min: 4.5 },
  { text: "--highlight-text", background: "--highlight-subtle", min: 4.5 },
  { text: "--chart-series-2", background: "--bg-surface", min: 3 },
  { text: "--text-on-brand-mark", background: "--brand-mark-odoo", min: 3 },
  { text: "--text-on-brand-mark", background: "--brand-mark-google-sheets", min: 3 },
  { text: "--text-on-brand-mark", background: "--brand-mark-zoho-crm", min: 3 },
  { text: "--text-on-brand-mark", background: "--brand-mark-email", min: 3 },
  // ADR-118: blue for people and records, the tinted card surfaces, and the stage ramp (text on its
  // tint and on surfaces at 4.5:1; the strip against the surface at 3:1).
  { text: "--text-on-info", background: "--info", min: 4.5 },
  { text: "--info-text", background: "--bg-surface", min: 4.5 },
  { text: "--info-text", background: "--bg-canvas", min: 4.5 },
  { text: "--info-text", background: "--info-subtle", min: 4.5 },
  ...["accent", "highlight", "info"].flatMap((c) => [
    { text: "--text-primary", background: `--${c}-surface`, min: 4.5 },
    { text: "--text-secondary", background: `--${c}-surface`, min: 4.5 },
  ]),
  ...[1, 2, 3, 4, 5, 6].flatMap((n) => [
    { text: `--ramp-${n}-text`, background: `--ramp-${n}-subtle`, min: 4.5 },
    { text: `--ramp-${n}-text`, background: "--bg-surface", min: 4.5 },
    { text: `--ramp-${n}`, background: "--bg-surface", min: 3 },
  ]),
  ...CATEGORIES.flatMap((c) => [
    { text: `--cat-${c}`, background: `--cat-${c}-subtle`, min: 3 },
    { text: `--cat-${c}`, background: "--bg-surface", min: 3 },
  ]),
];

/** Reads the custom properties of the light block, the pinned dark block and the system dark block. */
export function parseTokens(css: string): { light: TokenMap; dark: TokenMap; systemDark: TokenMap } {
  const block = (selector: RegExp): TokenMap => {
    const match = selector.exec(css);
    if (!match) throw new Error(`tokens.css: block ${selector} not found`);
    const body = css.slice(match.index + match[0].length, css.indexOf("}", match.index));
    const out: TokenMap = {};
    for (const m of body.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/g)) {
      if (m[1] && m[2]) out[m[1]] = m[2].trim();
    }
    return out;
  };
  return {
    light: block(/^:root\s*\{/m),
    dark: block(/^:root\[data-theme="dark"\]\s*\{/m),
    systemDark: block(/:root:not\(\[data-theme="light"\]\)\s*\{/),
  };
}

/** OKLCH (L 0–1, C, H degrees) to linear sRGB, clipped to the gamut (Björn Ottosson's matrices). */
export function oklchToLinearSrgb(l: number, c: number, h: number): [number, number, number] {
  const rad = (h * Math.PI) / 180;
  const a = c * Math.cos(rad);
  const b = c * Math.sin(rad);
  const l_ = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m_ = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s_ = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const clip = (x: number) => Math.min(1, Math.max(0, x));
  return [
    clip(4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_),
    clip(-1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_),
    clip(-0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_),
  ];
}

export function parseOklch(value: string): [number, number, number] {
  const m = /^oklch\(\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)\s*(?:\/\s*[\d.]+\s*)?\)$/.exec(value.trim());
  if (!m) throw new Error(`Not an oklch() colour: ${value}`);
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

/** WCAG relative luminance from linear sRGB. */
function colorChannels(value: string, tokens: TokenMap, depth = 0): [number, number, number] {
  if (depth > 12) throw new Error(`Circular colour token: ${value}`);
  const variable = /^var\((--[a-z0-9-]+)\)$/.exec(value.trim());
  if (variable) {
    const resolved = tokens[variable[1] ?? ""];
    if (!resolved) throw new Error(`Unknown colour token: ${value}`);
    return colorChannels(resolved, tokens, depth + 1);
  }
  const mix = /^color-mix\(in srgb, (.+) (\d+)%, (.+)\)$/.exec(value.trim());
  if (mix) {
    const weight = Number(mix[2]) / 100;
    const first = colorChannels(mix[1] ?? "", tokens, depth + 1);
    const second = colorChannels(mix[3] ?? "", tokens, depth + 1);
    const gamma = (v: number) => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);
    const linear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    return first.map((v, i) => linear(gamma(v) * weight + gamma(second[i] ?? 0) * (1 - weight))) as [
      number,
      number,
      number,
    ];
  }
  const hex = /^#([0-9a-f]{6})$/i.exec(value.trim());
  if (hex) {
    const digits = hex[1] ?? "";
    return [0, 2, 4].map((i) => {
      const v = Number.parseInt(digits.slice(i, i + 2), 16) / 255;
      return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    }) as [number, number, number];
  }
  return oklchToLinearSrgb(...parseOklch(value));
}

export function luminance(value: string, tokens: TokenMap = {}): number {
  const [r, g, b] = colorChannels(value, tokens);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a: string, b: string, tokens: TokenMap = {}): number {
  const [hi, lo] = [luminance(a, tokens), luminance(b, tokens)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

export interface PairResult {
  theme: Theme;
  text: string;
  background: string;
  ratio: number;
  min: number;
  pass: boolean;
}

export function checkContrast(tokens: { light: TokenMap; dark: TokenMap }): PairResult[] {
  const results: PairResult[] = [];
  for (const theme of ["light", "dark"] as const) {
    const t = theme === "dark" ? { ...tokens.light, ...tokens.dark } : tokens.light;
    for (const { text, min } of REQUIREMENTS) {
      for (const background of BACKGROUNDS) {
        const fg = t[text];
        const bg = t[background];
        if (!fg || !bg) throw new Error(`tokens.css (${theme}): ${!fg ? text : background} is missing`);
        const ratio = contrast(fg, bg, t);
        results.push({ theme, text, background, ratio, min, pass: ratio >= min });
      }
    }
    for (const { text, background, min } of PAIRS) {
      const fg = t[text];
      const bg = t[background];
      if (!fg || !bg) throw new Error(`tokens.css (${theme}): ${!fg ? text : background} is missing`);
      const ratio = contrast(fg, bg, t);
      results.push({ theme, text, background, ratio, min, pass: ratio >= min });
    }
  }
  return results;
}

/**
 * Collapses the whitespace inside a token value so two spellings of the same value compare equal.
 *
 * A multi-line value, such as the gradient behind the auth brand panel, is indented by one level
 * more inside `@media (prefers-color-scheme: dark)` than inside `:root[data-theme="dark"]`. Those
 * two values are the same CSS and render identically; comparing them literally reported drift that
 * was not there, and a check that reports a problem nobody can find is a check people learn to
 * ignore.
 */
const sameValue = (value: string | undefined): string | undefined => value?.replace(/\s+/g, " ").trim();

/** Keys whose values differ between the two dark blocks, ignoring how they are laid out. */
export function darkDrift(dark: TokenMap, systemDark: TokenMap): string[] {
  const keys = new Set([...Object.keys(dark), ...Object.keys(systemDark)]);
  return [...keys].filter((k) => sameValue(dark[k]) !== sameValue(systemDark[k])).sort();
}

function main(): void {
  const tokens = parseTokens(readFileSync(TOKENS_PATH, "utf8"));
  const results = checkContrast(tokens);
  for (const r of results) {
    const mark = r.pass ? "pass" : "FAIL";
    process.stdout.write(
      `${mark}  ${r.theme.padEnd(5)}  ${r.text.padEnd(20)} on ${r.background.padEnd(20)}  ${r.ratio.toFixed(2)}:1  (min ${r.min})\n`,
    );
  }
  const failed = results.filter((r) => !r.pass);
  const drift = darkDrift(tokens.dark, tokens.systemDark);
  if (drift.length > 0) {
    process.stdout.write(`FAIL  the two dark blocks in tokens.css differ for: ${drift.join(", ")}\n`);
  }
  if (failed.length > 0 || drift.length > 0) {
    process.stdout.write(
      `\n${failed.length} pair(s) below the minimum. Change the token in tokens.css (with an ADR, design system §2.1).\n`,
    );
    process.exitCode = 1;
  } else {
    process.stdout.write(`\nAll ${results.length} pairs meet design system §2.1.\n`);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
