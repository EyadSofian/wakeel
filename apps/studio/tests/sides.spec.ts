import { expect, type Page, test } from "@playwright/test";
import { BOT, json, mockAgents, SHOT_TIME, WS } from "./agents-fixtures";
import { CONVERSATION, mockConversations } from "./features-fixtures";
import { COUNTS, mockInbox, OPEN_THREAD } from "./inbox-fixtures";

/** ADR-135: moving between Studio and Diwan, where a person lands, and the links between the two. */
async function open(page: Page, route: string, { role = "owner", permissions }: Access = {}) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mockAgents(page, "default");
  await mockInbox(page, "default");
  await mockConversations(page, "default");
  const patch = async (url: string, change: (body: Json) => Json) =>
    page.route(url, async (route) => {
      if (route.request().method() !== "GET") return route.fallback();
      return json(route, 200, change(WORKSPACE));
    });
  if (role !== "owner" || permissions) {
    await patch(`**/v1/workspaces/${WS}`, (w) => ({ ...w, role, ...(permissions ? { permissions } : {}) }));
    await patch("**/v1/workspaces", (w) => ({ data: [{ ...w, role }], nextCursor: null }));
  }
  await page.clock.setFixedTime(SHOT_TIME);
  await page.goto(route);
  await expect(page.locator(".wk-frame-nav")).toBeVisible();
}

type Json = Record<string, unknown>;
interface Access {
  role?: string;
  permissions?: string[];
}
const WORKSPACE: Json = {
  id: WS,
  name: "Oasis Store",
  slug: "oasis",
  plan: "agency",
  region: "eu",
  settings: {},
  createdAt: SHOT_TIME.toISOString(),
  updatedAt: SHOT_TIME.toISOString(),
};
const STAFF = ["workspace.read", "member.read", "bot.read", "conversation.read", "inbox.read", "inbox.reply"];

const sides = (page: Page) => page.getByRole("navigation", { name: "Switch between Studio and Diwan" });
const side = (page: Page, name: string) => sides(page).getByRole("link", { name });
const rows = (page: Page) => page.getByRole("navigation", { name: "Studio", exact: true }).getByRole("link");

test("Each side shows its own pages, and the switch says which one is open", async ({ page }) => {
  await open(page, `/w/${WS}`);
  await expect(side(page, "Studio")).toHaveAttribute("aria-current", /page|true/);
  await expect(rows(page)).toHaveText(["Agents", "Usage", "Workspaces", "Team", "Settings"]);
  await side(page, "Diwan").click();
  await expect(page).toHaveURL(new RegExp(`/w/${WS}/inbox$`));
  await expect(rows(page)).toHaveText([
    "Inbox",
    "Contacts",
    "Deals",
    "Tasks",
    "Channels",
    "Pipelines",
    "Team",
    "Settings",
  ]);
  await expect(side(page, "Diwan")).toHaveAttribute("aria-current", /page|true/);
  await expect(side(page, "Studio")).not.toHaveAttribute("aria-current", /.*/);
});

test("The other side opens where it was left: the agent's page and the open conversation", async ({ page }) => {
  await open(page, `/w/${WS}/b/${BOT}/runs`);
  await side(page, "Diwan").click();
  await page.locator(".wk-thread-row").first().click();
  await expect(page).toHaveURL(new RegExp(`thread=${OPEN_THREAD}`));
  await side(page, "Studio").click();
  await expect(page).toHaveURL(new RegExp(`/b/${BOT}/runs$`));
  await side(page, "Diwan").click();
  await expect(page).toHaveURL(new RegExp(`/inbox\\?thread=${OPEN_THREAD}`));
});

test("Settings keep the column of the side they were opened from", async ({ page }) => {
  await open(page, `/w/${WS}/deals`);
  await rows(page).filter({ hasText: "Settings" }).click();
  await expect(page).toHaveURL(/settings\/general/);
  await expect(rows(page).first()).toHaveText("Inbox");
  await page.reload();
  await expect(rows(page).first()).toHaveText("Inbox");
});

test("The start page opens the side used last, and staff start in Diwan", async ({ page }) => {
  await open(page, `/w/${WS}`, { role: "agent", permissions: STAFF });
  await page.evaluate(() => localStorage.removeItem("wakeel-studio-side"));
  await page.goto("/");
  await expect(page).toHaveURL(new RegExp(`/w/${WS}/inbox$`));
  await expect(rows(page).filter({ hasText: "Channels" })).toHaveCount(0);
  await side(page, "Studio").click();
  await expect(rows(page).first()).toHaveText("Agents");
  await page.goto("/");
  await expect(page).toHaveURL(new RegExp(`/w/${WS}$`));
});

test("An owner's first visit opens Studio", async ({ page }) => {
  await open(page, "/");
  await expect(page).toHaveURL(new RegExp(`/w/${WS}$`));
});

test("Diwan says how many conversations nobody has taken, and says nothing at zero", async ({ page }) => {
  await open(page, `/w/${WS}`);
  await expect(sides(page).getByRole("link", { name: /Diwan.*1 conversation nobody has taken/ })).toBeVisible();
  await page.route(`**/v1/workspaces/${WS}/inbox/counts`, (route) => json(route, 200, { ...COUNTS, unassigned: 0 }));
  await page.reload();
  await expect(side(page, "Diwan")).toBeVisible();
  await expect(sides(page).locator(".wk-frame-side__count")).toHaveCount(0);
});

test("The folded column keeps both sides, by icon and by name", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("wakeel-studio-sidebar", "collapsed"));
  await open(page, `/w/${WS}`);
  await side(page, "Diwan").focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/inbox$/);
});

test("A member who may not read the inbox gets no switch", async ({ page }) => {
  await open(page, `/w/${WS}`, { role: "viewer", permissions: ["workspace.read", "bot.read"] });
  await expect(rows(page).first()).toHaveText("Agents");
  await expect(sides(page)).toHaveCount(0);
});

test("A conversation opens on the other side, both ways", async ({ page }) => {
  await open(page, `/w/${WS}/inbox?thread=${OPEN_THREAD}`);
  await page.getByRole("link", { name: "See what the agent did" }).click();
  await expect(page).toHaveURL(new RegExp(`/b/${BOT}/runs\\?conversation=${CONVERSATION}`));
  const panel = page.getByRole("complementary", { name: "Conversation" });
  await expect(panel).toContainText("10482");
  await panel.getByRole("link", { name: "Open in the inbox" }).click();
  await expect(page).toHaveURL(new RegExp(`/inbox\\?thread=${OPEN_THREAD}`));
});

test("Closing a linked conversation clears it from the address, and a wrong id opens the list", async ({ page }) => {
  await open(page, `/w/${WS}/b/${BOT}/runs?conversation=${CONVERSATION}`);
  const panel = page.getByRole("complementary", { name: "Conversation" });
  await panel.getByRole("button", { name: "Close" }).click();
  await expect(panel).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp(`/b/${BOT}/runs$`));
  await page.goto(`/w/${WS}/b/${BOT}/runs?conversation=nonsense`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Conversations");
  await expect(panel).toHaveCount(0);
});
