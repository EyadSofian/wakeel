import type { Page } from "@playwright/test";
import { BOT, json, problem, SHOT_TIME, WS } from "./agents-fixtures";
import { OPEN_THREAD } from "./inbox-fixtures";

/**
 * Mocks for the tickets screens (ADR-139): Arabic, English and mixed subjects in every status, and
 * one ticket with its whole history. Changes are applied to the ticket, so a flow sees its result.
 */
export type TicketsState = "default" | "empty" | "loading" | "error";
const ago = (minutes: number) => new Date(SHOT_TIME.getTime() - minutes * 60_000).toISOString();
const id = (prefix: string, n: number) => `${prefix}_01m9es2j2qzp9vvvrfg07epa${String(n).padStart(2, "0")}`;
export const ME = "mem_01m7a256m0a13warwhczsjhx01";
export const TICKET = id("tkt", 1);

const ticket = (n: number, over: Record<string, unknown>) => ({
  id: id("tkt", n),
  revision: 1,
  number: 43 - n,
  subject: "",
  summary: null,
  status: "open",
  priority: "normal",
  origin: "agent",
  assigneeMembershipId: null as string | null,
  threadId: id("thr", 10 + n),
  contactId: id("ct", n),
  botId: BOT,
  customerName: "مي عبد الله",
  channelKind: "whatsapp",
  solution: null as string | null,
  createdAt: ago(n * 55),
  updatedAt: ago(n * 20),
  solvedAt: null,
  ...over,
});

const LATE = ticket(1, {
  subject: "الطلب ORD-2026-45123 متأخر أسبوعًا والعميلة تطلب استرداد المبلغ",
  summary:
    "العميلة طلبت منذ أسبوع ولم يصلها الطلب.\nرقم الطلب ORD-2026-45123، وشركة الشحن تقول إنه خرج للتوصيل مرتين.\nتريد استرداد المبلغ إن لم يصل اليوم.",
  priority: "high",
  threadId: OPEN_THREAD,
});
export const TICKETS = [
  LATE,
  ticket(2, {
    subject: "Invoice shows the wrong company name",
    customerName: "Layla Hassan",
    channelKind: "web_chat",
    assigneeMembershipId: ME,
    status: "waiting",
  }),
  ticket(3, {
    subject: "مش قادر أدخل على حسابي بعد تغيير الـ password",
    customerName: "Omar الشريف",
    channelKind: "messenger",
    priority: "urgent",
  }),
  ticket(4, {
    subject: "Refund for a cancelled booking",
    customerName: null,
    channelKind: null,
    threadId: null,
    contactId: null,
    botId: null,
    origin: "member",
    assigneeMembershipId: ME,
    priority: "low",
  }),
];

const event = (n: number, kind: string, minutes: number, over: object = {}) => ({
  id: id("tkv", n),
  kind,
  actorMembershipId: null,
  toMembershipId: null,
  detail: null,
  at: ago(minutes),
  ...over,
});
const HISTORY = [
  event(1, "opened", 55),
  event(2, "assigned", 50, { actorMembershipId: ME, toMembershipId: ME }),
  event(3, "waiting", 45, { actorMembershipId: ME }),
  event(4, "open", 30),
  event(5, "handed_over", 20, { detail: "العميلة تسأل عن شخص مرة أخرى" }),
];

export async function mockTickets(page: Page, state: TicketsState = "default") {
  let one = { ...structuredClone(LATE), events: structuredClone(HISTORY) as object[] };
  const calls: { method: string; path: string; body: unknown; ifMatch: string | undefined }[] = [];
  const views: string[] = [];
  const base = `/v1/workspaces/${WS}/tickets`;
  await page.route(
    (url) => url.pathname === base || url.pathname.startsWith(`${base}/`),
    (route) => {
      const request = route.request();
      const url = new URL(request.url());
      const path = url.pathname.slice(base.length);
      if (state === "loading") return undefined;
      if (state === "error") return json(route, 500, problem);
      if (path === "/counts")
        return json(
          route,
          200,
          state === "empty"
            ? { unsolved: 0, mine: 0, unassigned: 0, waiting: 0 }
            : { unsolved: 4, mine: 2, unassigned: 2, waiting: 1 },
        );
      if (request.method() === "GET" && path === "") {
        views.push(url.searchParams.get("view") ?? "");
        const rows = state === "empty" || url.searchParams.get("view") === "solved" ? [] : TICKETS;
        return json(route, 200, { data: rows, nextCursor: null });
      }
      if (request.method() !== "GET") {
        const body = request.postDataJSON() as Record<string, never>;
        calls.push({ method: request.method(), path, body, ifMatch: request.headers()["if-match"] });
        const action = path.split("/")[2];
        const by = { actorMembershipId: ME };
        const change =
          action === "assign"
            ? { assigneeMembershipId: body["membershipId"] }
            : action === "solve"
              ? { status: "solved", solution: body["solution"] ?? null }
              : action === "reopen"
                ? { status: "open", solution: null }
                : body;
        const kind = action === "assign" ? "assigned" : action === "solve" ? "solved" : "reopened";
        one = {
          ...one,
          ...change,
          revision: one.revision + 1,
          events: action
            ? [
                ...one.events,
                event(90 + calls.length, kind, 0, { ...by, toMembershipId: body["membershipId"] ?? null }),
              ]
            : one.events,
        } as typeof one;
        return json(route, path === "" ? 201 : 200, one);
      }
      return json(route, 200, one);
    },
  );
  return { calls, views };
}
