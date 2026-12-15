import { expect, test } from "@playwright/test";
import { BOT, mockAgents, SHOT_TIME, WS } from "./agents-fixtures";
import { BOT as API_BOT } from "./canvas-fixtures";
import { mockAgentSettings, mockAudit, mockConversations, mockUsage, mockVersions } from "./features-fixtures";
import { CONN } from "./mock-api";

/**
 * CLAUDE.md §11 and p33-3: with Arabic chosen, the Studio's own words are Arabic. Each screen is
 * opened with the Arabic interface and every visible text node and accessible label is read. Any
 * Latin word left is reported, except where English is the content rather than the interface:
 *
 * - text people, bots or models wrote, which renders with `dir="auto"` or in a `bdi` (agent names,
 *   messages), and
 *   a translated sentence that carries such a name (it has Arabic in it);
 * - code, keys and identifiers (`code`, `kbd`, `pre`, `[lang="en"]`, `[dir="ltr"]`);
 * - brand and technical names, the same in every locale.
 */

const SAME_IN_EVERY_LOCALE = new Set([
  "Wakeelk",
  "Wakeel",
  "API",
  "JSON",
  "URL",
  "HTTP",
  "HTTPS",
  "MCP",
  "CSV",
  "PDF",
  "ID",
  "LLM",
  "SSE",
  "WhatsApp",
  "Messenger",
  "Instagram",
  "Chatwoot",
  "OpenAI",
  "Anthropic",
  "Google",
  "GPT",
  "Claude",
  "Gemini",
  "EN",
  "English",
  "POST",
  "GET",
  "KB",
  "MB",
  "GB",
  "ms",
  // Languages of the signature-check samples.
  "cURL",
  "Node",
  "Python",
  "PHP",
]);

const SCREENS: { name: string; route: string }[] = [
  { name: "agents home", route: `/w/${WS}` },
  { name: "create agent", route: `/w/${WS}/new-agent` },
  { name: "build", route: `/w/${WS}/b/${BOT}` },
  { name: "test", route: `/w/${WS}/b/${BOT}/test` },
  { name: "runs", route: `/w/${WS}/b/${BOT}/runs` },
  { name: "conversations", route: `/w/${WS}/b/${BOT}/runs?view=conversations` },
  { name: "versions", route: `/w/${WS}/b/${BOT}/versions` },
  { name: "agent settings", route: `/w/${WS}/b/${BOT}/settings` },
  { name: "knowledge", route: `/w/${WS}/b/${BOT}/knowledge` },
  { name: "tables", route: `/w/${WS}/b/${BOT}/tables` },
  { name: "connections", route: `/w/${WS}/b/${API_BOT}/connections` },
  { name: "connection", route: `/w/${WS}/b/${API_BOT}/connections/${CONN}` },
  { name: "missing connection", route: `/w/${WS}/b/${API_BOT}/connections/conn_missing` },
  { name: "general", route: `/w/${WS}/settings/general` },
  { name: "members", route: `/w/${WS}/settings/members` },
  { name: "api keys", route: `/w/${WS}/settings/api-keys` },
  { name: "models", route: `/w/${WS}/settings/models` },
  { name: "audit", route: `/w/${WS}/settings/audit` },
  { name: "usage", route: `/w/${WS}/usage` },
  { name: "agency", route: `/w/${WS}/agency` },
  { name: "security", route: "/account/security" },
];

test.use({ viewport: { width: 1440, height: 900 } });

for (const screen of SCREENS) {
  test(`${screen.name} has no English interface text in Arabic`, async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("wakeel-studio-locale", "ar"));
    await mockAgents(page, "default");
    for (const mock of [mockVersions, mockConversations, mockAgentSettings, mockAudit, mockUsage]) {
      await mock(page, "default");
    }
    await page.clock.setFixedTime(SHOT_TIME);
    await page.goto(screen.route);
    await page.waitForLoadState("networkidle");
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");

    const found = await page.evaluate(
      (allowed) => {
        const exempt = (el: Element | null) =>
          el?.closest('bdi, [dir="auto"], [dir="ltr"], [lang="en"], code, kbd, pre, script, style, svg, textarea') !=
          null;
        const visible = (el: Element) => {
          const box = el.getBoundingClientRect();
          const style = getComputedStyle(el);
          return box.width > 0 && box.height > 0 && style.visibility !== "hidden" && style.display !== "none";
        };
        // A sentence with Arabic in it is translated copy, even when it carries a name the person
        // wrote in English ("دور Nour Hassan"); only a string with no Arabic at all is untranslated.
        const words = (text: string) =>
          /[\u0600-\u06FF]/.test(text)
            ? []
            : (text.match(/[A-Za-z][A-Za-z'’-]+/g) ?? []).filter((w) => !allowed.includes(w.replace(/['’-]+$/, "")));
        const out = new Set<string>();
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
          const el = node.parentElement;
          if (el === null || exempt(el) || !visible(el)) continue;
          const left = words(node.textContent ?? "");
          if (left.length > 0) out.add(`text: ${(node.textContent ?? "").trim().slice(0, 80)}`);
        }
        for (const el of document.querySelectorAll("[aria-label], [title], [placeholder]")) {
          if (exempt(el)) continue;
          for (const attr of ["aria-label", "title", "placeholder"]) {
            const value = el.getAttribute(attr);
            if (value && words(value).length > 0) out.add(`${attr}: ${value.slice(0, 80)}`);
          }
        }
        return [...out];
      },
      [...SAME_IN_EVERY_LOCALE],
    );

    expect(found, `English left on ${screen.route}`).toEqual([]);
  });
}

test("switching to Arabic loads its catalogue and changes the whole screen at once", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("wakeel-studio-locale", "en"));
  await mockAgents(page, "default");
  await page.clock.setFixedTime(SHOT_TIME);
  await page.goto(`/w/${WS}`);
  await page.waitForLoadState("networkidle");
  await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
  // The Arabic catalogue is its own chunk: an English session has not fetched it.
  const arabicChunk = page.waitForResponse((r) => /\/assets\/arabic-[\w-]+\.js$/.test(r.url()));
  await page.getByRole("button", { name: "العربية" }).first().click();
  await arabicChunk;
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(page.getByRole("link", { name: "الوكلاء" }).first()).toBeVisible();
});
