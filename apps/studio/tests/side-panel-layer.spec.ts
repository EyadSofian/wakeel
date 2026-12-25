import { expect, type Locator, type Page, test } from "@playwright/test";
import { json, mockAgents, SHOT_TIME, WS } from "./agents-fixtures";
import { mockCrm } from "./crm-fixtures";
import { CHANNELS, mockInbox } from "./inbox-fixtures";
import { mockApi } from "./mock-api";
import { mockTickets } from "./tickets-fixtures";

/**
 * A side panel covers the page: a table's sticky header once showed through it. Every point of the
 * open panel must belong to the panel, on each page that has both a sticky table and a panel.
 */
async function covers(panel: Locator) {
  await expect(panel).toBeVisible();
  // An open panel makes the page deaf to the pointer, which would also hide it from the question
  // "what is drawn on top here?" below.
  await panel.page().addStyleTag({ content: "body, body * { pointer-events: auto !important; }" });
  await expect
    .poll(() =>
      panel.evaluate((el) => {
        const box = el.getBoundingClientRect();
        const over = new Set<string>();
        // From inside the rounded corners of a dialog, which show the scrim.
        const corner = 16;
        for (let x = box.left + corner; x < box.right - corner; x += 24)
          for (let y = box.top + corner; y < box.bottom - corner; y += 8) {
            const hit = document.elementFromPoint(x, y);
            if (hit && !el.contains(hit)) over.add(`${hit.tagName} ${hit.textContent?.slice(0, 20)}`);
          }
        return [...over];
      }),
    )
    .toEqual([]);
}

async function start(page: Page, path: string) {
  await page.setViewportSize({ width: 1280, height: 800 });
  // The page's entrance gives it a layer of its own, which hides the fault from everyone but the
  // people who asked their device for less motion.
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.clock.setFixedTime(SHOT_TIME);
  await page.goto(`/w/${WS}${path}`);
}

test("a deal's panel covers the deals table", async ({ page }) => {
  await mockAgents(page, "default");
  await mockCrm(page, "default");
  await start(page, "/deals");
  await page.getByRole("radio", { name: "Table" }).click();
  await page.getByRole("row").nth(1).click();
  await covers(page.getByRole("dialog"));
});

test("a ticket's panel covers the tickets table", async ({ page }) => {
  await mockAgents(page, "default");
  await mockInbox(page, "default");
  await mockTickets(page);
  await start(page, "/tickets");
  await page.getByRole("row", { name: /ORD-2026-45123/ }).press("Enter");
  await covers(page.getByRole("dialog", { name: "Ticket 42" }));
});

test("a connection's panel covers the page, and the question it asks covers the panel", async ({ page }) => {
  await mockApi(page, "default", "typical", "conversation", { integrations: true });
  await page.route(`**/v1/workspaces/${WS}/integrations*`, (route) =>
    json(route, 200, { data: [], nextCursor: null, outboundAddress: null }),
  );
  await page.route(`**/v1/workspaces/${WS}/channels`, (route) =>
    json(route, 200, { data: CHANNELS, nextCursor: null }),
  );
  await start(page, "/settings/integrations");
  await page.getByRole("row").nth(1).click();
  const panel = page.getByRole("dialog", { name: "Page" });
  await covers(panel);
  await panel.getByRole("button", { name: "Delete channel" }).click();
  await covers(page.getByRole("dialog", { name: "Delete this channel?" }));
});
