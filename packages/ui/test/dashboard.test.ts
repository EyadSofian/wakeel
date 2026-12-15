import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test } from "vitest";
import {
  ADD_CARD,
  AddCardBody,
  Card,
  chartGeometry,
  DashboardHeader,
  DateChip,
  dayPart,
  FeatureCard,
  FloatingSwitcher,
  FrameItemBody,
  FrameNav,
  formatBytes,
  formatStat,
  initials,
  LineChart,
  ProgressRow,
  progressOf,
  StatCard,
} from "../src/dashboard";

/** ADR-092: the dashboard widgets' arithmetic, their markup contract and their stylesheet. */

describe("chart geometry", () => {
  test("points stay inside the box, keep the insets and headroom, and the peak sits on the headroom", () => {
    const g = chartGeometry([0, 4, 8, 2], { inset: 6, headroom: 24, floor: 8 });
    expect(g.max).toBe(8);
    const xs = g.points.map((p) => p.x);
    for (const [i, x] of [6, 35.333, 64.667, 94].entries()) expect(xs[i]).toBeCloseTo(x, 2);
    expect(g.points[2]?.y).toBe(24);
    expect(g.points[0]?.y).toBe(92);
    for (const p of g.points) {
      expect(p.y).toBeGreaterThanOrEqual(24);
      expect(p.y).toBeLessThanOrEqual(92);
    }
  });

  test("two series share one scale when given it", () => {
    const a = chartGeometry([2, 4], { scale: 8 });
    const b = chartGeometry([8, 0], { scale: 8 });
    expect(a.max).toBe(8);
    expect(b.max).toBe(8);
    // The same value sits at the same height in both.
    expect(chartGeometry([4], { scale: 8 }).points[0]?.y).toBe(a.points[1]?.y);
    // The scale never squashes a series that is taller than it.
    expect(chartGeometry([10], { scale: 8 }).max).toBe(10);
  });

  test("the curve never leaves the range of its points (no overshoot below zero or above a peak)", () => {
    const g = chartGeometry([0, 10, 0, 10, 0]);
    const ys = [...g.line.matchAll(/,(-?[\d.]+)/g)].map((m) => Number(m[1]));
    const lo = Math.min(...g.points.map((p) => p.y));
    const hi = Math.max(...g.points.map((p) => p.y));
    for (const y of ys) {
      expect(y).toBeGreaterThanOrEqual(lo);
      expect(y).toBeLessThanOrEqual(hi);
    }
  });

  test("an all-zero week is a flat line on the floor, not a division by zero", () => {
    const g = chartGeometry([0, 0, 0]);
    expect(g.max).toBe(1);
    expect(new Set(g.points.map((p) => p.y))).toEqual(new Set([92]));
    expect(g.area.endsWith("Z")).toBe(true);
  });

  test("one day sits in the middle; no days draw nothing", () => {
    expect(chartGeometry([5]).points[0]?.x).toBe(50);
    expect(chartGeometry([])).toMatchObject({ line: "", area: "", points: [] });
  });
});

describe("progress", () => {
  test.each([
    [0, 25, 0, 0, "normal"],
    [19, 25, 0.76, 76, "normal"],
    [20, 25, 0.8, 80, "warning"],
    [25, 25, 1, 100, "error"],
    [30, 25, 1, 120, "error"],
  ] as const)("%i of %i", (used, limit, ratio, percent, tone) => {
    expect(progressOf(used, limit)).toEqual({ ratio, percent, tone });
  });

  test("no limit means no bar and no status", () => {
    expect(progressOf(1_000_000, null)).toEqual({ ratio: null, percent: null, tone: "normal" });
  });

  test("a zero limit is full, and an error only once something is used", () => {
    expect(progressOf(0, 0).tone).toBe("normal");
    expect(progressOf(1, 0).tone).toBe("error");
  });
});

describe("words and numbers", () => {
  test.each([
    [4, "evening"],
    [5, "morning"],
    [11, "morning"],
    [12, "afternoon"],
    [16, "afternoon"],
    [17, "evening"],
    [23, "evening"],
  ] as const)("hour %i is %s", (hour, part) => {
    expect(dayPart(hour)).toBe(part);
  });

  test("stat numbers group below 10 000 and go compact above", () => {
    expect(formatStat(9_999)).toBe("9,999");
    expect(formatStat(12_400)).toBe("12.4K");
    expect(formatStat(256, "ar-EG")).toBe("٢٥٦");
  });

  test("bytes read as people read them", () => {
    expect(formatBytes(0)).toBe("0 byte");
    expect(formatBytes(1536 * 1024)).toBe("1.5 MB");
    expect(formatBytes(10 * 1024 ** 3)).toBe("10 GB");
  });

  test("initials take the first letter of two words in any script", () => {
    expect(initials("Oasis Store")).toBe("OS");
    expect(initials("متجر الواحة")).toBe("ما");
    expect(initials("  ")).toBe("?");
  });
});

const html = (el: ReturnType<typeof h>) => renderToStaticMarkup(el);

describe("markup contract", () => {
  test("a stat card shows the formatted value, the caption, the trend and a hidden shape", () => {
    const out = html(
      h(StatCard, {
        icon: h("svg"),
        value: 12_400,
        caption: "Messages this week",
        trend: { label: "+12% from last week", good: true },
      }),
    );
    expect(out).toContain("12.4K");
    expect(out).toContain('dir="auto"');
    expect(out).toContain('data-good="true"');
    expect(out).toMatch(/<svg class="wk-stat__shape"[^>]*aria-hidden="true"/);
  });

  test("a loading stat card draws its own skeleton and no number", () => {
    const out = html(h(StatCard, { icon: h("svg"), value: 5, caption: "Live agents", loading: true }));
    expect(out).toContain('aria-busy="true"');
    expect(out).toContain("wk-skeleton--stat");
    expect(out).not.toContain(">5<");
  });

  test("a progress row is a meter with its numbers in words; no limit draws no bar", () => {
    const out = html(h(ProgressRow, { label: "Agents", used: 20, limit: 25 }));
    expect(out).toContain('role="meter"');
    expect(out).toContain('aria-valuetext="20 of 25"');
    expect(out).toContain('data-tone="warning"');
    const share = html(h(ProgressRow, { label: "Free", used: 10, limit: 10, status: false }));
    expect(share).toContain('role="meter"');
    expect(share).not.toContain("data-tone");
    const open = html(h(ProgressRow, { label: "Agents", used: 3, limit: null }));
    expect(open).not.toContain('role="meter"');
    expect(open).toContain("3 · No limit");
  });

  test("the switcher is a radio group with one tab stop on the chosen view", () => {
    const out = html(
      h(FloatingSwitcher<"a" | "b">, {
        label: "View",
        options: [
          { value: "a", label: "Overview" },
          { value: "b", label: "Agents" },
        ],
        value: "b",
        onChange: () => {},
      }),
    );
    expect(out).toContain('role="radiogroup"');
    expect(out.match(/tabindex="0"/g)).toHaveLength(1);
    expect(out).toMatch(/aria-checked="true"[^>]*tabindex="0"[^>]*>Agents</);
  });

  test("the chart labels every day for screen readers, with one tab stop", () => {
    const out = html(
      h(LineChart, {
        label: "Messages per day",
        valueName: "Messages",
        statusName: "Errors",
        days: [
          { label: "Mon", title: "Monday 7 December", value: 3, status: 0 },
          { label: "Tue", title: "Tuesday 8 December", value: 9, status: 1 },
        ],
      }),
    );
    expect(out).toContain('aria-label="Tuesday 8 December: 9 messages, 1 errors"');
    expect(out.match(/tabindex="0"/g)).toHaveLength(1);
  });

  test("the header, cards and add card render their parts", () => {
    expect(html(h(DashboardHeader, { title: "Agents", crumbs: ["Studio"] }))).toContain('aria-label="Breadcrumb"');
    // biome-ignore lint/correctness/noChildrenProp: createElement in a .ts test takes children as a prop
    expect(html(h(Card, { title: "Plan usage", children: "x" }))).toContain('<h2 class="wk-card__title">');
    expect(html(h(FeatureCard, { title: "Business plan", chips: ["25 agents"] }))).toContain("25 agents");
    expect(ADD_CARD).toBe("wk-add-card");
    expect(html(h(AddCardBody, { title: "New agent", icon: h("svg") }))).toContain("New agent");
    const row = h("a", { "aria-current": "page" }, "Agents");
    // biome-ignore lint/correctness/noChildrenProp: createElement in a .ts test takes children as a prop
    const nav = html(h(FrameNav, { label: "Studio", brand: "W", children: row }));
    expect(nav.match(/class="wk-frame-notch"/g)).toHaveLength(1);
    expect(nav).toMatch(/class="wk-frame-notch" data-hidden="true" aria-hidden="true"/);
    expect(html(h(FrameItemBody, { icon: h("svg"), label: "Agents", collapsed: true }))).toContain(
      '<span class="sr-only">Agents</span>',
    );
    expect(html(h(DateChip, { date: new Date("2026-12-12T10:00:00Z") }))).toContain('dateTime="2026-12-12"');
  });
});

describe("stylesheet", () => {
  const css = readFileSync(fileURLToPath(new URL("../src/dashboard.css", import.meta.url)), "utf8");
  const adr092 = css.slice(css.indexOf("ADR-092: one dashboard system"));

  test("the ADR-092 rules use tokens only: no raw colours or pixel values", () => {
    const body = adr092.replace(/\/\*[\s\S]*?\*\//g, "");
    expect(body).not.toMatch(/#[0-9a-f]{3,8}\b/i);
    expect(body).not.toMatch(/\b(rgb|rgba|hsl|oklch)\(/);
    // Media query breakpoints are the only pixel numbers allowed.
    const pixels = body.replace(/@media[^{]*\{/g, "").match(/\d+px/g) ?? [];
    expect(pixels).toEqual([]);
  });

  test("no gradient, glow or blur in the dashboard system", () => {
    expect(adr092).not.toMatch(/gradient\(|backdrop-filter|filter:\s*blur/);
  });

  test("the dead 72 px rail is gone", () => {
    expect(css).not.toMatch(/\.wk-rail/);
  });

  test("no group shortens its rows: every active row can reach the content edge", () => {
    // A margin on a group (collapsed dividers once had one) cuts the notch off from the content.
    const groupRules = [...adr092.matchAll(/([^{}]*\.wk-frame-group[^{}]*)\{([^}]*)\}/g)];
    for (const [, selector, body] of groupRules) {
      if (/::before|__label/.test(selector ?? "")) continue;
      expect(body, selector).not.toMatch(/margin-inline/);
    }
  });

  test("the notch is one element, mirrored for right-to-left pages", () => {
    expect(adr092).toMatch(/\[dir="rtl"\]\) \.wk-frame-notch::before/);
    expect(adr092).toMatch(/\[dir="rtl"\]\) \.wk-frame-notch::after/);
  });

  test("the current row draws no tab or corners of its own: the gliding notch does (Eyad, 2026-12-13)", () => {
    // Per-row corners would cut from row to row instead of gliding with the one notch element.
    expect(adr092).not.toMatch(/\.wk-frame-item\[(aria-current|data-status)[^\]]*\]::(before|after)/);
    const row = /\.wk-frame-item\[aria-current="page"\],[^{]*\{([^}]*)\}/.exec(adr092)?.[1] ?? "";
    expect(row).toContain("background: transparent");
  });

  test("the notch glides on the drawer spring's duration, and not at all with reduced motion", () => {
    expect(adr092).toMatch(/\.wk-frame-notch \{[^}]*transition: translate var\(--motion-drawer\) var\(--ease-out\)/);
    expect(adr092).toMatch(/prefers-reduced-motion: reduce\)[^@]*\.wk-frame-notch \{\s*transition: none/);
  });
});
