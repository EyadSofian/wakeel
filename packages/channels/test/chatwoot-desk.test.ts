import { describe, expect, test } from "vitest";
import { ChatwootDesk, DeskSettings, deskMessages } from "../src/chatwoot-desk";
import type { HttpRequest } from "../src/types";

/** ADR-123 §1: the web chat in front of a Chatwoot API inbox. Recorded shapes, no network. */

const desk = DeskSettings.parse({ kind: "chatwoot", baseUrl: "https://chat.example.test/", accountId: 2, inboxId: 29 });
const base = "https://chat.example.test/api/v1/accounts/2";

function fakeHttp(routes: Record<string, (req: HttpRequest) => unknown>) {
  const calls: HttpRequest[] = [];
  const http = async (req: HttpRequest) => {
    calls.push(req);
    const key = `${req.method} ${req.url.replace(base, "")}`;
    const handler = routes[key] ?? routes[key.split("?")[0] as string];
    if (!handler) return { status: 404, headers: {}, text: "{}" };
    return { status: 200, headers: {}, text: JSON.stringify(handler(req)) };
  };
  return { calls, http };
}

describe("desk settings", () => {
  test("only https, a positive account and inbox", () => {
    expect(
      DeskSettings.safeParse({ kind: "chatwoot", baseUrl: "http://chat.example.test", accountId: 2, inboxId: 29 })
        .success,
    ).toBe(false);
    expect(
      DeskSettings.safeParse({ kind: "chatwoot", baseUrl: "https://chat.example.test", accountId: 0, inboxId: 29 })
        .success,
    ).toBe(false);
    expect(desk.baseUrl).toBe("https://chat.example.test");
  });
});

describe("contacts and conversations", () => {
  test("a known trainee is found by identifier, updated, and their open conversation in this inbox is reused", async () => {
    const { calls, http } = fakeHttp({
      "GET /contacts/search": () => ({
        payload: [
          { id: 5, identifier: "site:odoo:9", email: "other@example.test" },
          { id: 77, identifier: "site:odoo:4521", email: "ahmed@example.test", custom_attributes: { keep: 1 } },
        ],
      }),
      "PUT /contacts/77": () => ({}),
      "GET /contacts/77/conversations": () => ({
        payload: [
          { id: 300, inbox_id: 18, status: "open", created_at: 30 },
          { id: 901, inbox_id: 29, status: "resolved", created_at: 10 },
          { id: 905, inbox_id: 29, status: "pending", created_at: 20 },
        ],
      }),
    });
    const cw = new ChatwootDesk(desk, "cw-token-canary", http);
    const contactId = await cw.contactFor({
      identifier: "site:odoo:4521",
      name: "م. أحمد",
      email: "ahmed@example.test",
      attributes: { isEnrolled: true },
    });
    expect(contactId).toBe(77);
    expect(await cw.conversationFor(contactId)).toBe(905);
    const update = calls.find((c) => c.url === `${base}/contacts/77` && c.method !== "GET");
    expect(JSON.parse(update?.body ?? "{}")).toEqual({
      name: "م. أحمد",
      email: "ahmed@example.test",
      custom_attributes: { keep: 1, isEnrolled: true },
    });
    expect(calls.every((c) => c.headers?.["api_access_token"] === "cw-token-canary")).toBe(true);
  });

  test("a new visitor gets a contact in the inbox and a new conversation from its source id", async () => {
    const { calls, http } = fakeHttp({
      "GET /contacts/search": () => ({ payload: [] }),
      "POST /contacts": () => ({
        payload: { contact: { id: 88, contact_inboxes: [{ source_id: "src-88", inbox: { id: 29 } }] } },
      }),
      "GET /contacts/88/conversations": () => ({ payload: [] }),
      "GET /contacts/88": () => ({
        payload: { id: 88, contact_inboxes: [{ source_id: "src-88", inbox: { id: 29 } }] },
      }),
      "POST /conversations": () => ({ id: 950, inbox_id: 29 }),
    });
    const cw = new ChatwootDesk(desk, "t", http);
    const contactId = await cw.contactFor({ identifier: "visitor:v_abc" });
    expect(contactId).toBe(88);
    expect(JSON.parse(calls.find((c) => c.url === `${base}/contacts` && c.method === "POST")?.body ?? "{}")).toEqual({
      inbox_id: 29,
      identifier: "visitor:v_abc",
      name: "زائر الموقع",
    });
    expect(await cw.conversationFor(88)).toBe(950);
    expect(JSON.parse(calls.find((c) => c.url === `${base}/conversations`)?.body ?? "{}")).toEqual({
      source_id: "src-88",
      inbox_id: 29,
      contact_id: 88,
    });
  });

  test("a contact with no inbox link gets one before its first conversation", async () => {
    const { http } = fakeHttp({
      "GET /contacts/12/conversations": () => ({ payload: [] }),
      "GET /contacts/12": () => ({ payload: { id: 12, contact_inboxes: [{ source_id: "wa", inbox: { id: 3 } }] } }),
      "POST /contacts/12/contact_inboxes": () => ({ source_id: "src-12", inbox: { id: 29 } }),
      "POST /conversations": (req) => ({ id: JSON.parse(req.body ?? "{}").source_id === "src-12" ? 960 : 0 }),
    });
    expect(await new ChatwootDesk(desk, "t", http).conversationFor(12)).toBe(960);
  });

  test("a visitor message is posted as incoming with the page; a Chatwoot refusal throws", async () => {
    const { calls, http } = fakeHttp({ "POST /conversations/905/messages": () => ({ id: 1 }) });
    const cw = new ChatwootDesk(desk, "t", http);
    await cw.postVisitorMessage(905, "عايز دورة HVAC", { path: "/shop/hvac", title: "HVAC" });
    expect(JSON.parse(calls[0]?.body ?? "{}")).toEqual({
      content: "عايز دورة HVAC",
      message_type: "incoming",
      content_attributes: { page: { path: "/shop/hvac", title: "HVAC" } },
    });
    await expect(cw.postVisitorMessage(906, "x")).rejects.toThrow();
  });
});

describe("what the widget may read", () => {
  test("private notes and activity are never returned; cards, choices and attachments keep their shape", () => {
    const shaped = deskMessages([
      { id: 1, content: "عايز دورة", message_type: 0, sender: { type: "contact" }, created_at: 1 },
      { id: 2, content: "ملاحظة داخلية", message_type: 1, private: true, created_at: 2 },
      { id: 3, content: "Conversation was assigned", message_type: 2, created_at: 3 },
      {
        id: 4,
        content: "دورة تكييف\nhttps://engosoft.com/shop/hvac",
        message_type: 1,
        content_type: "cards",
        content_attributes: {
          items: [
            {
              title: "دورة تكييف وتبريد",
              description: "تصميم أنظمة HVAC",
              media_url: "https://engosoft.com/web/image/1223",
              actions: [
                { type: "link", text: "engosoft.com", uri: "https://engosoft.com/shop/hvac" },
                { type: "postback", text: "اسأل عنها", payload: "hvac" },
              ],
            },
          ],
        },
        sender: { type: "agent_bot" },
        created_at: 4,
      },
      {
        id: 5,
        content: "اختر:",
        message_type: "outgoing",
        content_type: "input_select",
        content_attributes: { items: [{ title: "نعم", value: "نعم" }] },
        sender: { type: "user", name: "سارة" },
        created_at: 5,
      },
      {
        id: 6,
        content: "",
        message_type: 1,
        attachments: [{ file_type: "image", data_url: "https://files.example.test/a.png" }],
        created_at: 6,
      },
      {
        id: 7,
        content: "صورة",
        message_type: 1,
        content_type: "cards",
        content_attributes: {
          items: [
            {
              title: "x",
              media_url: "javascript:alert(1)",
              actions: [{ type: "link", text: "y", uri: "javascript:alert(1)" }],
            },
          ],
        },
        created_at: 7,
      },
    ]);
    expect(shaped.map((m) => m.id)).toEqual([1, 4, 5, 6, 7]);
    expect(shaped[0]).toMatchObject({ author: "visitor", text: "عايز دورة" });
    expect(shaped[1]).toMatchObject({
      author: "bot",
      cards: [
        {
          title: "دورة تكييف وتبريد",
          subtitle: "تصميم أنظمة HVAC",
          imageUrl: "https://engosoft.com/web/image/1223",
          links: [{ label: "engosoft.com", url: "https://engosoft.com/shop/hvac" }],
          replies: [{ label: "اسأل عنها", value: "hvac" }],
        },
      ],
    });
    expect(shaped[2]).toMatchObject({
      author: "staff",
      staffName: "سارة",
      text: "اختر:",
      choices: [{ label: "نعم", value: "نعم" }],
    });
    expect(shaped[3]).toMatchObject({ images: ["https://files.example.test/a.png"] });
    expect(shaped[4]?.cards?.[0]).toEqual({ title: "x", links: [], replies: [] });
  });
});
