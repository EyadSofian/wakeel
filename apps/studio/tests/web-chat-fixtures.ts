import type { Page } from "@playwright/test";
// The real preview page, so the shots and the flow draw the widget the site gets (ADR-124 §3).
import { widgetPreviewPage } from "../../channels/src/widget";
import { BOT, json, problem, SHOT_TIME, WS } from "./agents-fixtures";

/**
 * Mocks for Agent → Web chat (ADR-124): the agent's web chat channel, its widget settings with
 * Arabic and mixed-direction popups, a save that returns a new ETag (or a conflict), the AI's
 * proposals, and the preview page itself. Registered after `mockAgents`.
 */
/** `anyOrigin`: the default channel with no allowed sites, so the Deploy page warns (audit F-08). */
export type WebChatState = "default" | "empty" | "loading" | "error" | "conflict" | "anyOrigin";

export const CHANNEL = "chn_01m9es2j2qzp9vvvrfg07epa41";
const at = (minutes: number) => new Date(SHOT_TIME.getTime() - minutes * 60_000).toISOString();

const channel = {
  id: CHANNEL,
  kind: "web_chat",
  name: "دردشة الموقع",
  status: "active",
  health: "healthy",
  healthDetail: null,
  botId: BOT,
  bridgeConnectionId: null,
  settings: {},
  hasSecrets: true,
  webhookUrl: `https://api.wakeel.test/chat/v1/${CHANNEL}.js`,
  lastReceivedAt: at(5),
  createdAt: at(60 * 24 * 10),
};

export const SETTINGS = {
  title: "ماجد",
  subtitle: "مساعد أكاديمية التدريب الهندسي",
  greeting: "أهلًا بك، أقدر أساعدك تختار الدورة المناسبة لمسارك.",
  color: "#2bcfce",
  accentColor: "#ec4d25",
  language: "ar",
  starters: ["عايز أتعلم Revit", "مواعيد الدورات القادمة", "هل الشهادة معتمدة؟"],
  popups: [
    {
      text: "محتار في **{{course}}**؟ اسألني عن المحتوى والمواعيد",
      ask: "عايز أعرف تفاصيل الدورة دي",
      askLabel: "اسأل ماجد",
      showOn: ["/courses/"],
      guestOnly: true,
      en: { text: "Questions about **{{course}}**? Ask me", askLabel: "Ask" },
    },
    {
      text: "طلبك رقم ORD-2026-45123؟ تابع حالته من هنا",
      link: "https://academy.example.test/my/orders",
      linkLabel: "طلباتي",
      loggedInOnly: true,
      showOn: ["/my/"],
    },
    {
      text: "خصم الشتاء على كل الدورات حتى نهاية الشهر",
      code: "WINTER26",
      codeLabel: "انسخ الرمز",
      priority: true,
      activeFrom: "2026-12-01",
      activeUntil: "2026-12-31",
    },
  ],
  popupDelayMs: 3500,
  popupRotateMs: 9000,
};

/** A 1×1 PNG, standing for an uploaded picture. */
const AVATAR_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

const view = (settings: Record<string, unknown>, etag: string, hasIdentitySecret = false) => ({
  channelId: CHANNEL,
  botId: BOT,
  settings,
  scriptUrl: `https://api.wakeel.test/chat/v1/${CHANNEL}.js`,
  pageUrl: `https://api.wakeel.test/chat/v1/${CHANNEL}/page`,
  origins: ["https://academy.example.test"],
  hasIdentitySecret,
  etag,
});

export const DRAFTED = {
  popups: [
    {
      popup: {
        text: "تبحث عن دورة BIM؟ أرشح لك الأنسب لخبرتك",
        ask: "أي دورة BIM تناسب مهندس مدني مبتدئ؟",
        askLabel: "رشّح لي",
        showOn: ["/courses/"],
        en: { text: "Looking for a BIM course? I can suggest one" },
      },
      why: "Course pages are where visitors compare courses.",
    },
    {
      popup: { text: "أول مرة هنا؟ اسألني عن الدورات والشهادات", showOnHome: true, guestOnly: true },
      why: "New visitors land on the home page.",
    },
  ],
  notes: "Two popups from 38 pages. Check the course names before saving.",
  pagesRead: 38,
};

/** What the flow saw: each save's body and its If-Match. */
export interface WebChatCalls {
  saves: { body: Record<string, unknown>; ifMatch: string | undefined }[];
  drafts: number;
  uploads: { mime: string }[];
}

export async function mockWebChat(page: Page, state: WebChatState): Promise<WebChatCalls> {
  const calls: WebChatCalls = { saves: [], drafts: 0, uploads: [] };
  let current = view(SETTINGS, '"w-0000000000000001"');
  if (state === "anyOrigin") current = { ...current, origins: [] };
  const preview = widgetPreviewPage();
  await page.route("**/chat/v1/preview.html", (route) =>
    route.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: preview.html }),
  );
  await page.route("https://academy.example.test/avatar.png", (route) => route.fulfill({ status: 404, body: "" }));
  await page.route(`**/v1/workspaces/${WS}/channels`, (route) => {
    if (state === "loading") return undefined;
    if (state === "error") return json(route, 500, problem);
    if (route.request().method() === "POST")
      return json(route, 201, {
        channel,
        setup: { webhookUrl: channel.webhookUrl, verifyToken: null, signingKey: "k" },
      });
    return json(route, 200, { data: state === "empty" ? [] : [channel], nextCursor: null });
  });
  await page.route(`**/v1/workspaces/${WS}/channels/${CHANNEL}/widget`, async (route) => {
    const request = route.request();
    if (request.method() === "GET") return json(route, 200, current);
    const body = request.postDataJSON() as Record<string, unknown>;
    calls.saves.push({ body, ifMatch: request.headers()["if-match"] });
    if (state === "conflict")
      return json(route, 409, {
        type: "about:blank",
        title: "Someone else changed this document",
        status: 409,
        code: "revision_conflict",
        fix: "Reload to see their changes.",
      });
    current = view(body, `"w-000000000000000${calls.saves.length + 1}"`, current.hasIdentitySecret);
    return json(route, 200, current);
  });
  await page.route(`**/v1/workspaces/${WS}/channels/${CHANNEL}/widget/avatar`, (route) => {
    const body = route.request().postDataJSON() as { mime: string };
    calls.uploads.push({ mime: body.mime });
    const ext = body.mime === "image/webp" ? "webp" : "png";
    return json(route, 201, { avatarUrl: `https://api.wakeel.test/chat/v1/${CHANNEL}/avatar/0123456789abcdef.${ext}` });
  });
  await page.route("https://api.wakeel.test/chat/v1/*/avatar/*", (route) =>
    route.fulfill({ status: 200, contentType: "image/png", body: AVATAR_PNG }),
  );
  await page.route(`**/v1/workspaces/${WS}/channels/${CHANNEL}/widget/identity-secret`, (route) => {
    current = { ...current, hasIdentitySecret: true };
    return json(route, 201, { identitySecret: "wk_test_identity_secret_shown_once" });
  });
  await page.route(`**/v1/workspaces/${WS}/channels/${CHANNEL}/widget/popups/draft`, (route) => {
    calls.drafts += 1;
    return json(route, 200, DRAFTED);
  });
  return calls;
}
