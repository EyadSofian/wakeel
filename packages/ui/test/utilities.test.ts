import { readFileSync } from "node:fs";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test } from "vitest";
import {
  DashboardHeader,
  FrameAccountMenu,
  FrameUtilities,
  FrameUtilitiesProvider,
  LanguageSwitch,
  ThemeSwitch,
} from "../src/dashboard";

/** ADR-098: the theme, the language and the person's menu at the top end of every page. */

const html = (node: ReturnType<typeof h>) => renderToStaticMarkup(node);

// createElement in a .ts test: these components' props require `children`, so it is passed as one.
const controls = h(FrameUtilities, {
  label: "Theme, language and account",
  // biome-ignore lint/correctness/noChildrenProp: see above
  children: h("button", { id: "theme", type: "button" }, "T"),
});
const inFrame = (child: ReturnType<typeof h>) =>
  // biome-ignore lint/correctness/noChildrenProp: see above
  h(FrameUtilitiesProvider, { value: controls, children: child });

describe("the header's top line", () => {
  test("draws the frame's controls after the breadcrumb, before the title", () => {
    const out = html(inFrame(h(DashboardHeader, { title: "Knowledge", crumbs: ["Studio"] })));
    expect(out).toContain('class="wk-dash-header__top"');
    expect(out.indexOf('aria-label="Breadcrumb"')).toBeLessThan(out.indexOf('class="wk-utilities"'));
    expect(out.indexOf('class="wk-utilities"')).toBeLessThan(out.indexOf("<h1"));
  });

  test("a page without a breadcrumb still has the controls in its corner", () => {
    const out = html(inFrame(h(DashboardHeader, { title: "Good morning" })));
    expect(out).toContain('class="wk-dash-header__top"');
    expect(out).not.toContain("Breadcrumb");
  });

  test("outside a frame with controls, a header without a breadcrumb has no empty line", () => {
    expect(html(h(DashboardHeader, { title: "Agents" }))).not.toContain("wk-dash-header__top");
  });

  test("the controls sit at the inline end, so they move to the left in Arabic", () => {
    const sheet = readFileSync(new URL("../src/dashboard.css", import.meta.url), "utf8");
    expect(sheet).toContain(".wk-dash-header__top > .wk-utilities {\n  margin-inline-start: auto;");
  });
});

describe("the theme switch", () => {
  const props = {
    onToggle: () => undefined,
    labels: { toLight: "Switch to the light theme", toDark: "Switch to the dark theme" },
    sun: h("svg", { id: "sun" }),
    moon: h("svg", { id: "moon" }),
  };

  test("names what it switches to", () => {
    expect(html(h(ThemeSwitch, { ...props, theme: "light" }))).toContain('aria-label="Switch to the dark theme"');
    expect(html(h(ThemeSwitch, { ...props, theme: "dark" }))).toContain('aria-label="Switch to the light theme"');
  });

  test("keeps both icons so they can trade places, and the swap reads motion tokens", () => {
    const out = html(h(ThemeSwitch, { ...props, theme: "dark" }));
    expect(out).toContain('data-theme-now="dark"');
    expect(out).toContain('id="sun"');
    expect(out).toContain('id="moon"');
    const sheet = readFileSync(new URL("../src/dashboard.css", import.meta.url), "utf8");
    expect(sheet).toContain("rotate: var(--motion-swap-turn);");
    expect(sheet).toContain("scale: var(--motion-swap-scale);");
  });
});

describe("the language switch", () => {
  test("marks the current language and names each in itself", () => {
    const out = html(
      h(LanguageSwitch, {
        label: "Language",
        value: "ar",
        onChange: () => undefined,
        options: [
          { value: "en", short: "EN", name: "English", lang: "en" },
          { value: "ar", short: "ع", name: "العربية", lang: "ar" },
        ],
      }),
    );
    expect(out).toContain('aria-pressed="false" aria-label="English" title="English" lang="en"');
    expect(out).toContain('aria-pressed="true" aria-label="العربية" title="العربية" lang="ar"');
  });

  test("gives a finger a 44 px target", () => {
    const sheet = readFileSync(new URL("../src/dashboard.css", import.meta.url), "utf8");
    const coarse = sheet.slice(sheet.indexOf("@media (pointer: coarse) {\n  .wk-utility"));
    expect(coarse.slice(0, coarse.indexOf("\n}\n"))).toContain("height: var(--size-touch);");
  });
});

describe("the person's menu in the bar", () => {
  test("is a round avatar button that opens a menu", () => {
    const out = html(
      h(FrameAccountMenu, {
        label: "Account",
        name: "Nour Hassan",
        email: "nour@oasis.example",
        entries: [],
        signOut: { label: "Sign out", icon: null, onSelect: () => undefined },
      }),
    );
    expect(out).toContain('class="wk-utility wk-account__avatar"');
    expect(out).toContain('aria-haspopup="menu"');
    expect(out).toContain('title="Account"');
    // The avatar alone: the name and role are in the menu, not beside it.
    expect(out).not.toContain("wk-frame-card__text");
  });
});
