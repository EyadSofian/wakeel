import type { Page } from "@playwright/test";
import { BOT, mockAgents, SHOT_TIME, WS } from "./agents-fixtures";
import { mockCrm } from "./crm-fixtures";
import { mockConversations, mockUsage } from "./features-fixtures";
import { mockInbox, OPEN_THREAD } from "./inbox-fixtures";
import { mockTickets, TICKET } from "./tickets-fixtures";

/** The pages people open on a phone (ADR-141), for the flows and the pictures. */
export const PHONE_PAGES = {
  agents: "",
  build: `/b/${BOT}`,
  test: `/b/${BOT}/test`,
  conversations: `/b/${BOT}/runs`,
  usage: "/usage",
  inbox: "/inbox",
  thread: `/inbox?thread=${OPEN_THREAD}`,
  tickets: "/tickets",
  ticket: `/tickets?ticket=${TICKET}`,
  tasks: "/tasks",
  contacts: "/contacts",
  deals: "/deals",
  members: "/settings/members",
  integrations: "/settings/integrations",
  general: "/settings/general",
} as const;

export async function openPhone(page: Page, path: string, width = 390) {
  await page.setViewportSize({ width, height: 844 });
  await mockAgents(page, "default");
  await mockCrm(page, "default");
  await mockInbox(page, "default");
  await mockTickets(page);
  await mockConversations(page, "default");
  await mockUsage(page, "default");
  await page.clock.setFixedTime(SHOT_TIME);
  await page.goto(`/w/${WS}${path}`);
  await page.waitForLoadState("networkidle");
}
