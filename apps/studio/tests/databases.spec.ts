import { expect, type Page, test } from "@playwright/test";
import { BOT, json, mockAgents, WS } from "./agents-fixtures";
import { mockCards } from "./crm-fixtures";
import {
  DATABASE,
  DATABASE_ID,
  KB,
  mockDatabases,
  mockKnowledgeBase,
  PRODUCT_ROWS,
  QUERY_PROBLEM,
} from "./database-fixtures";
import { mockInbox } from "./inbox-fixtures";
import { mockApi } from "./mock-api";

const LOOKUP =
  "select status, delivery_date from orders where order_number = :order_number and customer_phone = :phone";

/** A customer's own database (ADR-137): connect it, look something up in it, sync it as knowledge. */

test("a connection string fills the form, and Connect sends the parts and nothing else", async ({ page }) => {
  let connected = false;
  await mockApi(page, "default", "typical", "conversation", { integrations: true });
  await mockDatabases(page, { connections: () => (connected ? [DATABASE] : []) });
  await page.route(`**/v1/workspaces/${WS}/integrations`, async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    expect(route.request().postDataJSON()).toEqual({
      provider: "database",
      name: "Shop",
      engine: "mysql",
      host: "db.shop.example",
      port: 3307,
      srv: false,
      database: "shop",
      username: "reader",
      password: "p@ss",
    });
    connected = true;
    return json(route, 201, DATABASE);
  });
  await page.goto(`/w/${WS}/settings/integrations`);
  await page.getByRole("article", { name: "Database" }).getByRole("button", { name: "Connect" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByTestId("outbound-address")).toHaveText("203.0.113.10");
  await dialog.getByLabel("Name", { exact: true }).fill("Shop");
  const paste = dialog.getByLabel("Connection string (optional)");
  await paste.fill("not a database");
  await expect(dialog.getByText("This is not a connection string we know.")).toBeVisible();
  await paste.fill("mysql://reader:p%40ss@db.shop.example:3307/shop");
  await expect(paste).toHaveValue("");
  await expect(dialog.getByLabel("Type")).toHaveValue("mysql");
  await expect(dialog.getByLabel("Server", { exact: true })).toHaveValue("db.shop.example");
  await dialog.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(dialog).toBeHidden();
  await page.getByRole("row").filter({ hasText: DATABASE.name }).click();
  const sheet = page.getByRole("dialog", { name: DATABASE.name });
  await expect(sheet).toContainText("wakeelk_reader");
  await expect(sheet).toContainText("db.shop.example");
});

test("MongoDB may be found by name, and a server given by number asks for its certificate", async ({ page }) => {
  await mockApi(page, "default", "typical", "conversation", { integrations: true });
  await mockDatabases(page, { connections: () => [] });
  await page.goto(`/w/${WS}/settings/integrations`);
  await page.getByRole("article", { name: "Database" }).getByRole("button", { name: "Connect" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByLabel("Port", { exact: true })).toHaveValue("5432");
  await dialog.getByLabel("Type").selectOption("mongodb");
  await expect(dialog.getByLabel("Port", { exact: true })).toHaveValue("27017");
  await dialog.getByRole("checkbox", { name: /mongodb\+srv/ }).check();
  await expect(dialog.getByLabel("Port", { exact: true })).toBeDisabled();
  const certificate = dialog.getByLabel("Server certificate (optional)");
  await expect(certificate).not.toHaveAttribute("required", "");
  await dialog.getByLabel("Server", { exact: true }).fill("203.0.113.9");
  await expect(certificate).toHaveAttribute("required", "");
  await expect(dialog.getByText("This server is given by number")).toBeVisible();
});

async function addLookup(page: Page) {
  await page.goto(`/w/${WS}/b/${BOT}`);
  const browse = page.getByRole("button", { name: "Browse cards" });
  await expect(page.getByRole("button", { name: "Add component" }).or(browse).first()).toBeVisible();
  if (!(await browse.isVisible())) await page.getByRole("button", { name: "Add component" }).click();
  await browse.click();
  const library = page.getByRole("dialog");
  await library.getByRole("textbox", { name: "Search cards" }).fill("Look up in a database");
  await library.getByRole("listitem").filter({ hasText: "Look up in a database" }).getByRole("button").click();
}

test("an agent's lookup: tables, values from the chat and from the customer, and a try", async ({ page }) => {
  let saved: { tools: { name: string; [k: string]: unknown }[] } | undefined;
  let failNext = true;
  await mockAgents(page, "default");
  await mockInbox(page, "default");
  await mockCards(page);
  await mockDatabases(page, {
    query: async (route) => {
      if (failNext) {
        failNext = false;
        return route.fulfill({
          status: 422,
          contentType: "application/problem+json",
          body: JSON.stringify(QUERY_PROBLEM),
        });
      }
      expect(route.request().postDataJSON()).toEqual({
        query: LOOKUP,
        parameters: [
          { name: "order_number", type: "text", description: "The order number on the receipt" },
          { name: "phone", type: "text", description: "", endUser: "phone" },
        ],
        values: { order_number: "ORD-12", phone: "01001234567" },
      });
      return json(route, 200, { columns: ["status"], rows: [["خرج للتوصيل"]], more: false });
    },
  });
  page.on("request", (r) => {
    if (r.method() === "PUT" && r.url().endsWith("/agent")) saved = r.postDataJSON().spec ?? r.postDataJSON();
  });
  await addLookup(page);

  const query = page.getByLabel("Query", { exact: true });
  await expect(query).toBeVisible();
  await page.getByRole("button", { name: "Show tables" }).click();
  await page.getByText("public.orders").click();
  await expect(page.getByText("customer_phone")).toBeVisible();

  await query.fill("delete from orders");
  await expect(page.getByText(/The query can only read/)).toBeVisible();
  const tryIt = page.getByRole("button", { name: "Try it" });
  await expect(tryIt).toBeDisabled();

  await query.fill(LOOKUP);
  const first = page.getByRole("group", { name: ":order_number" });
  await first.getByLabel("What it is").fill("The order number on the receipt");
  const second = page.getByRole("group", { name: ":phone" });
  await second.getByLabel("Filled by").selectOption("customer");
  await expect(second.getByLabel("Field in the customer's record")).toHaveValue("phone");

  await page.getByLabel("Sample for order_number").fill("ORD-12");
  await expect(tryIt).toBeDisabled();
  await page.getByLabel("Sample for phone").fill("01001234567");
  await tryIt.click();
  await expect(page.getByText('column "order_no" does not exist')).toBeVisible();
  await tryIt.click();
  await expect(page.getByRole("cell", { name: "خرج للتوصيل" })).toBeVisible();

  // What is saved: the model may fill the order number only; the phone never reaches its inputs.
  await expect
    .poll(() => saved?.tools.find((t) => t.name === "find_in_database"))
    .toMatchObject({
      connector: "database",
      connectionId: DATABASE_ID,
      approval: "never",
      fixed: { query: LOOKUP, limit: 5 },
      input: { properties: { order_number: {} }, required: ["order_number"] },
    });
  const tool = saved?.tools.find((t) => t.name === "find_in_database") as unknown as { input: { properties: object } };
  expect(Object.keys(tool.input.properties)).toEqual(["order_number"]);
});

test("rows as knowledge: trying the query offers its columns, and the source is saved with a schedule", async ({
  page,
}) => {
  let sent: unknown;
  await mockAgents(page, "default");
  await mockInbox(page, "default");
  await mockKnowledgeBase(page, (body) => {
    sent = body;
  });
  await mockDatabases(page, { query: (route) => json(route, 200, PRODUCT_ROWS) });
  await page.goto(`/w/${WS}/b/${BOT}/knowledge/${KB}`);
  await page.getByRole("button", { name: "Text, page or database" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Source type").selectOption("database");
  await dialog.getByLabel("Source name").fill("Courses");
  await dialog.getByLabel("Account").selectOption(DATABASE_ID);
  const add = dialog.getByRole("button", { name: "Add source" });
  const query = dialog.getByLabel("Query", { exact: true });
  await query.fill("select id from products where id = :id");
  await expect(dialog.getByText(/Remove :id/)).toBeVisible();
  await query.fill("select id, title, description, price from products");
  await expect(add).toBeDisabled();
  await dialog.getByRole("button", { name: "Try it" }).click();
  await expect(dialog.getByText("Revit للمبتدئين")).toBeVisible();
  await expect(dialog.getByLabel("Column that identifies a row")).toHaveValue("id");
  await expect(dialog.getByLabel("Column with the title")).toHaveValue("title");
  await dialog.getByLabel("Read again").selectOption("1 hour");
  await add.click();
  await expect(dialog).toBeHidden();
  expect(sent).toEqual({
    source: {
      kind: "database",
      name: "Courses",
      connectionId: DATABASE_ID,
      query: "select id, title, description, price from products",
      keyColumn: "id",
      titleColumn: "title",
      maxRows: 1000,
    },
    schedule: "1 hour",
  });
});
