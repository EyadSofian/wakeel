import type { Page, Route } from "@playwright/test";
import { BOT, json, SHOT_TIME, WS } from "./agents-fixtures";

/** A connected database, its tables and what its queries answer (ADR-137), in Arabic and English. */
export const DATABASE_ID = "int_01m9es2j2qzp9vvvrfg07epa07";
const at = SHOT_TIME.toISOString();
export const DATABASE = {
  id: DATABASE_ID,
  revision: 0,
  provider: "database",
  name: "طلبات المتجر Orders",
  settings: { engine: "postgres", host: "db.shop.example", port: 5432, database: "shop", username: "wakeelk_reader" },
  status: "connected",
  statusDetail: null,
  lastCheckedAt: at,
  createdAt: at,
  updatedAt: at,
};
export const TABLES = {
  tables: [
    {
      name: "public.orders",
      columns: [
        { name: "id", type: "bigint" },
        { name: "order_number", type: "text" },
        { name: "status", type: "text" },
        { name: "delivery_date", type: "date" },
        { name: "customer_phone", type: "text" },
      ],
    },
    {
      name: "public.products",
      columns: [
        { name: "id", type: "bigint" },
        { name: "title", type: "text" },
        { name: "description", type: "text" },
        { name: "price", type: "numeric" },
      ],
    },
    { name: "public.stock", columns: [{ name: "product_id", type: "bigint" }] },
  ],
  more: false,
};
export const ORDER_ROWS = {
  columns: ["status", "delivery_date"],
  rows: [["خرج للتوصيل اليوم", "2026-12-26"]],
  more: false,
};
export const PRODUCT_ROWS = {
  columns: ["id", "title", "description", "price"],
  rows: [
    [1, "دورة إدارة المشاريع PMP", "٣٥ ساعة تدريب مع اختبارات تجريبية", "4500.00"],
    [2, "Revit للمبتدئين", "من الصفر إلى أول مشروع كامل", "3200.00"],
    [3, "Primavera P6", null, "3900.00"],
  ],
  more: true,
};
export const QUERY_PROBLEM = {
  type: "about:blank",
  status: 422,
  code: "database_query_failed",
  title: "The database could not run the query",
  detail: 'column "order_no" does not exist',
  fix: "Correct the query, then try it again.",
  requestId: "req_fixture",
};

export const KB = "kb_01m7a256m0a13warwhczsjhx9b";

/** One empty knowledge base; `onAdd` gets the body of a source that is added. */
export async function mockKnowledgeBase(page: Page, onAdd?: (body: unknown) => void): Promise<void> {
  const root = `/v1/workspaces/${WS}/bots/${BOT}/knowledge-bases`;
  await page.route(`**${root}**`, async (route) => {
    if (new URL(route.request().url()).pathname === `${root}/${KB}`)
      return json(route, 200, {
        id: KB,
        botId: BOT,
        name: "الدورات Courses",
        description: "",
        embeddingModel: "openai:text-embedding-3-large",
        settings: {},
        revision: '"fixture"',
      });
    if (route.request().method() === "POST") {
      onAdd?.(route.request().postDataJSON());
      return json(route, 201, {});
    }
    return json(route, 200, { data: [], nextCursor: null });
  });
}

export interface DatabaseMock {
  connections?: () => unknown[];
  tables?: (route: Route) => Promise<void> | void;
  query?: (route: Route) => Promise<void> | void;
}

/** Answers the connection routes; call it after the page's own mocks, so these win. */
export async function mockDatabases(page: Page, mock: DatabaseMock = {}): Promise<void> {
  await page.route(`**/v1/workspaces/${WS}/integrations**`, async (route) => {
    const path = new URL(route.request().url()).pathname;
    const method = route.request().method();
    if (path.endsWith("/tables")) return mock.tables ? mock.tables(route) : json(route, 200, TABLES);
    if (path.endsWith("/query")) return mock.query ? mock.query(route) : json(route, 200, ORDER_ROWS);
    if (method === "GET")
      return json(route, 200, {
        data: mock.connections ? mock.connections() : [DATABASE],
        nextCursor: null,
        outboundAddress: "203.0.113.10",
      });
    return route.fallback();
  });
}
