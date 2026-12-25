import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import { json, problem, SHOT_TIME, WS } from "./agents-fixtures";
import { DETAIL, type InboxState, OPEN_THREAD } from "./inbox-fixtures";

/**
 * Files and WhatsApp templates in the inbox (ADR-133), over `mockInbox`: a conversation with every
 * state a file can be in, the template list, and an upload that lands or is refused by its name.
 */
const FILES = "https://files.example.test";
const id = (prefix: string, n: number) => `${prefix}_01m9es2j2qzp9vvvrfg07epa${String(n).padStart(2, "0")}`;
const ago = (minutes: number) => new Date(SHOT_TIME.getTime() - minutes * 60_000).toISOString();
const CHANNEL = DETAIL.thread?.channelId;
const PICTURE = readFileSync(new URL("../../parser/tests/fixtures/scanned-arabic.png", import.meta.url));

const file = (n: number, over: object) => ({
  id: id("iatt", n),
  fileName: null,
  mimeType: "image/png",
  sizeBytes: 18_966,
  status: "stored",
  understanding: null,
  ...over,
});
const line = (n: number, kind: string, body: string | null, attachment: object, over: object = {}) => ({
  ...DETAIL.messages[0],
  id: id("imsg", 20 + n),
  seq: 20 + n,
  kind,
  body,
  attachments: [attachment],
  createdAt: ago(20 - n),
  ...over,
});
const mine = {
  direction: "outbound",
  authorType: "member",
  authorMembershipId: DETAIL.thread?.ownerMembershipId,
  delivery: { id: id("iout", 30), state: "delivered", errorCode: null, errorDetail: null },
};

export const FILE_MESSAGES = [
  line(1, "image", "دي صورة الفاتورة", file(1, { understanding: "فاتورة مطبوعة باسم مي عبد الله بتاريخ 3 ديسمبر" })),
  line(2, "audio", null, file(2, { mimeType: "audio/ogg", understanding: "محتاجة أعرف الطلب هيوصل إمتى لو سمحت" })),
  line(
    3,
    "file",
    null,
    file(3, { fileName: "عقد الاشتراك Q4-2026.pdf", mimeType: "application/pdf", sizeBytes: 482_113 }),
    mine,
  ),
  line(4, "file", null, file(4, { fileName: "catalogue.pdf", mimeType: "application/pdf", status: "too_large" })),
  line(5, "image", null, file(5, { status: "failed", sizeBytes: null })),
  line(6, "image", null, file(6, { status: "pending", sizeBytes: null })),
];

const template = (n: number, over: object) => ({
  id: id("tmpl", n),
  channelId: CHANNEL,
  name: "order_update",
  language: "ar",
  category: "utility",
  status: "approved",
  header: null,
  body: "",
  footer: null,
  buttons: [],
  variables: [],
  unsupported: null,
  syncedAt: ago(90),
  ...over,
});
export const TEMPLATES = [
  template(1, {
    body: "أهلًا {{1}}، طلبك رقم {{2}} خرج للشحن وهيوصل خلال يومين.",
    footer: "إنجوسوفت",
    buttons: ["تتبع الطلب"],
    variables: [
      { key: "1", example: "منى" },
      { key: "2", example: "ORD-2026-45123" },
    ],
  }),
  template(2, {
    name: "welcome_back",
    language: "en",
    category: "marketing",
    body: "Hello, we have new courses this month.",
  }),
  template(3, { name: "spring_offer", category: "marketing", status: "rejected", body: "عرض الربيع على كل الكورسات" }),
  template(4, { name: "invoice_ready", body: "فاتورتك جاهزة", unsupported: "header_media" }),
];

export interface FilesCalls {
  sent: Record<string, unknown>[];
  templates: Record<string, unknown>[];
  assigned: Record<string, unknown>[];
  stored: number;
}

export async function mockInboxFiles(
  page: Page,
  { templates = "default", thread = {} }: { templates?: InboxState; thread?: object } = {},
): Promise<FilesCalls> {
  const calls: FilesCalls = { sent: [], templates: [], assigned: [], stored: 0 };
  const inbox = `**/v1/workspaces/${WS}/inbox`;
  const open = `${inbox}/threads/${OPEN_THREAD}`;
  const detail = {
    ...DETAIL,
    thread: { ...DETAIL.thread, ...thread },
    messages: [...DETAIL.messages.slice(0, 2), ...FILE_MESSAGES],
    notes: [],
    lastSeq: 26,
  };
  const accepted = { messageId: id("imsg", 90), outboundId: id("iout", 90), seq: 27, replayed: false, outboundIds: [] };
  await page.route(`${open}?**`, (route) => json(route, 200, detail));
  await page.route(`${open}/messages`, (route) => {
    calls.sent.push(route.request().postDataJSON());
    return json(route, 202, accepted);
  });
  await page.route(`${open}/template`, (route) => {
    calls.templates.push(route.request().postDataJSON());
    return json(route, 202, accepted);
  });
  await page.route(`${open}/assign`, (route) => {
    calls.assigned.push(route.request().postDataJSON());
    return json(route, 200, detail.thread);
  });
  await page.route(`${open}/attachments`, (route) => {
    const { fileName, mimeType, sizeBytes } = route.request().postDataJSON();
    if (fileName.endsWith(".exe"))
      return json(route, 422, {
        ...problem,
        status: 422,
        code: "validation_failed",
        errors: [{ path: "mimeType", code: "type_not_allowed", message: "Not allowed" }],
      });
    calls.stored += 1;
    return json(route, 201, {
      attachment: file(40 + calls.stored, { fileName, mimeType, sizeBytes, status: "pending" }),
      upload: { url: `${FILES}/up`, method: "PUT", headers: { "content-type": mimeType }, expiresAt: ago(-5) },
    });
  });
  await page.route(`${inbox}/attachments/*/complete`, (route) => json(route, 200, file(41, {})));
  await page.route(`${inbox}/attachments/*/url`, (route) => json(route, 200, { url: `${FILES}/picture.png` }));
  const cors = {
    "access-control-allow-origin": "*",
    "access-control-allow-methods": "PUT",
    "access-control-allow-headers": "*",
  };
  await page.route(`${FILES}/up`, (route) => route.fulfill({ status: 200, headers: cors }));
  await page.route(`${FILES}/picture.png`, (route) => route.fulfill({ contentType: "image/png", body: PICTURE }));
  await page.route(`**/v1/workspaces/${WS}/channels/*/templates`, (route) =>
    templates === "loading"
      ? undefined
      : templates === "error"
        ? json(route, 500, problem)
        : json(route, 200, { data: templates === "empty" ? [] : TEMPLATES, nextCursor: null }),
  );
  await page.route(`**/v1/workspaces/${WS}/channels/*/templates/sync`, (route) =>
    json(route, 200, { data: TEMPLATES, nextCursor: null }),
  );
  return calls;
}

export const attach = (page: Page, ...names: string[]) =>
  page
    .locator(".wk-composer input[type=file]")
    .setInputFiles(names.map((name) => ({ name, mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 test") })));
