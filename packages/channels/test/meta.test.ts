import { describe, expect, test } from "vitest";
import {
  type DownloadPort,
  DownloadTooLarge,
  egressDownload,
  type HttpRequest,
  type HttpResponse,
  hmacHex,
  instagramDriver,
  messengerDriver,
  type OutboundCommand,
  parseMessaging,
  parseWhatsApp,
  whatsappDriver,
} from "../src/index";

const APP_SECRET = "app-secret-canary";
const wa = (value: object) =>
  JSON.stringify({
    object: "whatsapp_business_account",
    entry: [{ id: "1", changes: [{ field: "messages", value }] }],
  });
const meta = { phone_number_id: "109", display_phone_number: "20 101 234 5678" };

describe("WhatsApp parsing", () => {
  test("a text message with the customer's profile name", () => {
    const batch = parseWhatsApp(
      wa({
        metadata: meta,
        contacts: [{ wa_id: "201012345678", profile: { name: "مي أحمد" } }],
        messages: [
          {
            id: "wamid.A",
            from: "201012345678",
            timestamp: "1781688000",
            type: "text",
            text: { body: "مرحبا، عايزة أسأل عن الكورس" },
          },
        ],
      }),
    );
    expect(batch.messages).toHaveLength(1);
    expect(batch.messages[0]).toMatchObject({
      from: { externalId: "201012345678", phone: "+201012345678", name: "مي أحمد" },
      message: { providerMessageId: "wamid.A", kind: "text", body: "مرحبا، عايزة أسأل عن الكورس" },
    });
    expect(batch.messages[0]?.message.sentAt.toISOString()).toBe("2026-06-17T09:20:00.000Z");
  });

  test("a customer with a username arrives by business-scoped id and gets no invented phone number", () => {
    const batch = parseWhatsApp(
      wa({
        metadata: meta,
        contacts: [{ user_id: "BSUID.abc123", profile: { name: "Sara", username: "@sara" } }],
        messages: [
          { id: "wamid.B", user_id: "BSUID.abc123", timestamp: "1781688000", type: "text", text: { body: "hi" } },
        ],
      }),
    );
    expect(batch.messages[0]?.from).toEqual({
      externalId: "BSUID.abc123",
      bsuid: "BSUID.abc123",
      username: "@sara",
      name: "Sara",
    });
  });

  test.each([
    ["image", { image: { id: "m1", mime_type: "image/jpeg", caption: "ده الوصل" } }, "image", "ده الوصل", "image/jpeg"],
    ["video", { video: { id: "m2", mime_type: "video/mp4" } }, "video", null, "video/mp4"],
    [
      "audio",
      { audio: { id: "m3", mime_type: "audio/ogg; codecs=opus", voice: true } },
      "audio",
      null,
      "audio/ogg; codecs=opus",
    ],
    [
      "document",
      { document: { id: "m4", mime_type: "application/pdf", filename: "cv.pdf", caption: "سيرتي" } },
      "file",
      "سيرتي",
      "application/pdf",
    ],
    ["sticker", { sticker: { id: "m5", mime_type: "image/webp" } }, "image", null, "image/webp"],
  ] as const)("a %s message keeps the media id for download", (type, extra, kind, body, mime) => {
    const batch = parseWhatsApp(
      wa({
        metadata: meta,
        messages: [{ id: `w.${type}`, from: "201012345678", timestamp: "1781688000", type, ...extra }],
      }),
    );
    const m = batch.messages[0]?.message;
    expect(m).toMatchObject({ kind, body });
    expect(m?.attachments[0]).toMatchObject({ mimeType: mime });
    expect(m?.attachments[0]?.providerMediaId).toMatch(/^m\d$/);
  });

  test("voice notes are marked, documents keep their file name", () => {
    const voice = parseWhatsApp(
      wa({ messages: [{ id: "a", from: "2010", timestamp: "1", type: "audio", audio: { id: "m", voice: true } }] }),
    );
    expect(voice.messages[0]?.message.payload).toEqual({ voice: true });
    const doc = parseWhatsApp(
      wa({
        messages: [
          { id: "b", from: "2010", timestamp: "1", type: "document", document: { id: "m", filename: "cv.pdf" } },
        ],
      }),
    );
    expect(doc.messages[0]?.message.attachments[0]?.fileName).toBe("cv.pdf");
  });

  test("a location, a button reply, a list reply, a template button and a reaction", () => {
    const batch = parseWhatsApp(
      wa({
        messages: [
          {
            id: "l",
            from: "201012345678",
            timestamp: "1",
            type: "location",
            location: { latitude: 30.04, longitude: 31.23, name: "التحرير", address: "القاهرة" },
          },
          {
            id: "b1",
            from: "201012345678",
            timestamp: "1",
            type: "interactive",
            interactive: { type: "button_reply", button_reply: { id: "yes", title: "أيوه" } },
          },
          {
            id: "b2",
            from: "201012345678",
            timestamp: "1",
            type: "interactive",
            interactive: { type: "list_reply", list_reply: { id: "c3", title: "الكورس الثالث" } },
          },
          {
            id: "b3",
            from: "201012345678",
            timestamp: "1",
            type: "button",
            button: { text: "تأكيد", payload: "confirm" },
          },
          {
            id: "r",
            from: "201012345678",
            timestamp: "1",
            type: "reaction",
            reaction: { message_id: "wamid.X", emoji: "👍" },
          },
        ],
      }),
    );
    const [loc, b1, b2, b3, r] = batch.messages.map((x) => x.message);
    expect(loc).toMatchObject({ kind: "location", payload: { latitude: 30.04, longitude: 31.23, name: "التحرير" } });
    expect(b1).toMatchObject({ kind: "interactive", body: "أيوه", payload: { postback: "yes" } });
    expect(b2).toMatchObject({ kind: "interactive", payload: { postback: "c3" } });
    expect(b3).toMatchObject({ kind: "interactive", payload: { postback: "confirm" } });
    expect(r).toMatchObject({ kind: "text", body: "👍", payload: { reaction: true, reactionTo: "wamid.X" } });
  });

  test("a reply to one of our messages and a click-to-WhatsApp ad referral are kept", () => {
    const batch = parseWhatsApp(
      wa({
        messages: [
          {
            id: "q",
            from: "201012345678",
            timestamp: "1",
            type: "text",
            text: { body: "ده بكام؟" },
            context: { id: "wamid.OURS" },
            referral: { source_url: "https://fb.me/ad", headline: "خصم 20%", source_type: "ad" },
          },
        ],
      }),
    );
    expect(batch.messages[0]?.message).toMatchObject({
      replyToProviderId: "wamid.OURS",
      payload: { referral: { url: "https://fb.me/ad", headline: "خصم 20%" } },
    });
  });

  test("a message type we do not support is kept honestly, not dropped", () => {
    const batch = parseWhatsApp(wa({ messages: [{ id: "u", from: "201012345678", timestamp: "1", type: "order" }] }));
    expect(batch.messages[0]?.message).toMatchObject({
      kind: "text",
      body: null,
      payload: { unsupportedType: "order" },
    });
  });

  test("statuses: sent, delivered, read, and a failure with its reason", () => {
    const batch = parseWhatsApp(
      wa({
        statuses: [
          { id: "s1", status: "sent", timestamp: "1781688000", recipient_id: "2010" },
          { id: "s2", status: "delivered", timestamp: "1781688001" },
          { id: "s3", status: "read", timestamp: "1781688002" },
          {
            id: "s4",
            status: "failed",
            timestamp: "1781688003",
            errors: [
              {
                code: 131047,
                title: "Re-engagement message",
                error_data: { details: "Message failed to send because more than 24 hours have passed" },
              },
            ],
          },
          { id: "s5", status: "deleted", timestamp: "1781688003" },
        ],
      }),
    );
    expect(batch.statuses.map((s) => [s.providerMessageId, s.state])).toEqual([
      ["s1", "sent"],
      ["s2", "delivered"],
      ["s3", "read"],
      ["s4", "failed"],
    ]);
    expect(batch.statuses[3]).toMatchObject({ errorCode: "131047", errorDetail: expect.stringContaining("24 hours") });
  });

  test("garbage, another field, and an empty body parse to nothing without throwing", () => {
    for (const body of [
      "not json",
      "{}",
      JSON.stringify({ entry: [{ changes: [{ field: "account_update", value: {} }] }] }),
      wa({ messages: [{ id: "x", timestamp: "1", type: "text" }] }),
    ]) {
      expect(parseWhatsApp(body).messages).toEqual([]);
    }
  });
});

const request = (
  rawBody: string,
  headers: Record<string, string | undefined> = {},
  query: Record<string, string | undefined> = {},
) => ({
  method: "POST",
  rawBody,
  headers,
  query,
});

describe("Meta signatures and handshake", () => {
  const body = wa({ messages: [] });
  const sig = `sha256=${hmacHex(APP_SECRET, body)}`;

  test.each([whatsappDriver, messengerDriver, instagramDriver])(
    "$kind accepts a correct signature and refuses a wrong one",
    (driver) => {
      const ctx = { secrets: { appSecret: APP_SECRET }, settings: {} };
      expect(driver.verify(request(body, { "x-hub-signature-256": sig }), ctx)).toEqual({ ok: true });
      expect(driver.verify(request(`${body} `, { "x-hub-signature-256": sig }), ctx)).toEqual({
        ok: false,
        code: "channel_signature_invalid",
      });
      expect(driver.verify(request(body, {}), ctx)).toEqual({ ok: false, code: "channel_signature_invalid" });
      expect(driver.verify(request(body, { "x-hub-signature-256": "sha256=zz" }), ctx)).toEqual({
        ok: false,
        code: "channel_signature_invalid",
      });
      expect(driver.verify(request(body, { "x-hub-signature-256": sig }), { secrets: {}, settings: {} })).toEqual({
        ok: false,
        code: "channel_unavailable",
      });
    },
  );

  test("the hub challenge is answered only for the right verify token", () => {
    const ctx = { secrets: { verifyToken: "vt-1" }, settings: {} };
    const ok = { "hub.mode": "subscribe", "hub.verify_token": "vt-1", "hub.challenge": "12345" };
    expect(whatsappDriver.handshake?.({ method: "GET", rawBody: "", headers: {}, query: ok }, ctx)).toBe("12345");
    expect(
      whatsappDriver.handshake?.(
        { method: "GET", rawBody: "", headers: {}, query: { ...ok, "hub.verify_token": "nope" } },
        ctx,
      ),
    ).toBeNull();
    expect(
      whatsappDriver.handshake?.(
        { method: "GET", rawBody: "", headers: {}, query: { ...ok, "hub.mode": "unsubscribe" } },
        ctx,
      ),
    ).toBeNull();
    expect(
      whatsappDriver.handshake?.({ method: "GET", rawBody: "", headers: {}, query: ok }, { secrets: {}, settings: {} }),
    ).toBeNull();
  });
});

function recorder(response: HttpResponse | Error) {
  const calls: HttpRequest[] = [];
  return {
    calls,
    http: async (req: HttpRequest) => {
      calls.push(req);
      if (response instanceof Error) throw response;
      return response;
    },
  };
}
const ok = (json: unknown): HttpResponse => ({ status: 200, headers: {}, text: JSON.stringify(json) });
const fail = (status: number, error: object): HttpResponse => ({
  status,
  headers: {},
  text: JSON.stringify({ error }),
});
const cmd = (over: Partial<OutboundCommand> = {}): OutboundCommand => ({
  to: "201012345678",
  clientKey: "k-1",
  kind: "text",
  body: "أهلا بيك",
  messageId: "imsg_1",
  ...over,
});
const waCtx = (http: ReturnType<typeof recorder>["http"]) => ({
  secrets: { accessToken: "tok-canary" },
  settings: { phoneNumberId: "109" },
  http,
});

describe("WhatsApp sending", () => {
  test("a text message goes to the phone number id with a bearer token and returns the wamid", async () => {
    const r = recorder(ok({ messages: [{ id: "wamid.SENT" }] }));
    const result = await whatsappDriver.send(cmd(), waCtx(r.http));
    expect(result).toEqual({ outcome: "sent", providerMessageId: "wamid.SENT" });
    expect(r.calls[0]?.url).toBe("https://graph.facebook.com/v23.0/109/messages");
    expect(r.calls[0]?.headers?.["authorization"]).toBe("Bearer tok-canary");
    expect(JSON.parse(r.calls[0]?.body ?? "{}")).toEqual({
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: "201012345678",
      type: "text",
      text: { body: "أهلا بيك", preview_url: false },
    });
  });

  test("one to three short options become reply buttons; more stay as text", async () => {
    const buttons = recorder(ok({ messages: [{ id: "w" }] }));
    await whatsappDriver.send(
      cmd({
        body: "تحب نكمل؟\n\n1. أيوه\n2. لا",
        options: [
          { label: "أيوه", value: "yes" },
          { label: "لا", value: "no" },
        ],
      }),
      waCtx(buttons.http),
    );
    expect(JSON.parse(buttons.calls[0]?.body ?? "{}")).toMatchObject({
      type: "interactive",
      interactive: {
        type: "button",
        action: { buttons: [{ reply: { id: "yes", title: "أيوه" } }, { reply: { id: "no", title: "لا" } }] },
      },
    });
    const many = recorder(ok({ messages: [{ id: "w" }] }));
    await whatsappDriver.send(
      cmd({ options: ["a", "b", "c", "d"].map((x) => ({ label: x, value: x })) }),
      waCtx(many.http),
    );
    expect(JSON.parse(many.calls[0]?.body ?? "{}").type).toBe("text");
  });

  test("media, location, a quoted reply and a template have the right shape", async () => {
    const r = recorder(ok({ messages: [{ id: "w" }] }));
    await whatsappDriver.send(
      cmd({ kind: "image", body: "الوصل", media: { url: "https://files.example/a.jpg" } }),
      waCtx(r.http),
    );
    await whatsappDriver.send(
      cmd({ kind: "file", body: "", media: { url: "https://files.example/a.pdf", name: "a.pdf" } }),
      waCtx(r.http),
    );
    await whatsappDriver.send(
      cmd({ kind: "location", body: "القاهرة", location: { latitude: 30, longitude: 31, title: "المكتب" } }),
      waCtx(r.http),
    );
    await whatsappDriver.send(cmd({ replyToProviderId: "wamid.Q" }), waCtx(r.http));
    await whatsappDriver.send(
      cmd({ kind: "template", template: { name: "order_update", language: "ar", params: ["أحمد", "45123"] } }),
      waCtx(r.http),
    );
    const [image, file, location, quoted, template] = r.calls.map((c) => JSON.parse(c.body ?? "{}"));
    expect(image).toMatchObject({ type: "image", image: { link: "https://files.example/a.jpg", caption: "الوصل" } });
    expect(file).toMatchObject({ type: "document", document: { filename: "a.pdf" } });
    expect(file.document.caption).toBeUndefined();
    expect(location).toMatchObject({
      type: "location",
      location: { latitude: 30, longitude: 31, name: "المكتب", address: "القاهرة" },
    });
    expect(quoted.context).toEqual({ message_id: "wamid.Q" });
    expect(template).toMatchObject({
      type: "template",
      template: {
        name: "order_update",
        language: { code: "ar" },
        components: [
          {
            type: "body",
            parameters: [
              { type: "text", text: "أحمد" },
              { type: "text", text: "45123" },
            ],
          },
        ],
      },
    });
  });

  test.each([
    [fail(400, { code: 131047, message: "Re-engagement message" }), "rejected", "window_closed"],
    [fail(400, { code: 131026, message: "Message undeliverable" }), "rejected", "undeliverable"],
    [fail(401, { code: 190, message: "Error validating access token" }), "rejected", "token_expired"],
    [fail(400, { code: 132001, message: "Template name does not exist" }), "rejected", "template_missing"],
    [
      fail(400, { code: 4242, message: "Something odd", error_data: { details: "Odd details" } }),
      "rejected",
      "provider_rejected",
    ],
    [fail(429, { code: 130429, message: "Rate limit hit" }), "retry_later", "provider_busy"],
    [fail(400, { code: 131056, message: "Pair rate limit" }), "retry_later", "provider_busy"],
    [{ status: 503, headers: {}, text: "<html>" } as HttpResponse, "retry_later", "provider_busy"],
  ])("provider answer %# is mapped to %s (%s)", async (response, outcome, code) => {
    const result = await whatsappDriver.send(cmd(), waCtx(recorder(response).http));
    expect(result).toMatchObject({ outcome, code });
  });

  test("a network failure is unknown, never a rejection: it may have been delivered", async () => {
    const result = await whatsappDriver.send(cmd(), waCtx(recorder(new Error("socket hang up")).http));
    expect(result).toEqual({ outcome: "unknown", detail: "socket hang up" });
  });

  test("a missing token or phone number id is a clear configuration error and sends nothing", async () => {
    const r = recorder(ok({}));
    expect(await whatsappDriver.send(cmd(), { secrets: {}, settings: {}, http: r.http })).toMatchObject({
      outcome: "rejected",
      code: "channel_not_configured",
    });
    expect(r.calls).toHaveLength(0);
  });

  test("health reads quality and reports a bad token", async () => {
    const good = await whatsappDriver.health?.(
      waCtx(recorder(ok({ quality_rating: "GREEN", display_phone_number: "+20 101" })).http),
    );
    expect(good).toEqual({ health: "healthy", detail: "+20 101" });
    const low = await whatsappDriver.health?.(waCtx(recorder(ok({ quality_rating: "RED" })).http));
    expect(low?.health).toBe("warning");
    const bad = await whatsappDriver.health?.(waCtx(recorder(fail(401, { code: 190 })).http));
    expect(bad).toMatchObject({ health: "error" });
    expect((await whatsappDriver.health?.({ secrets: {}, settings: {}, http: recorder(ok({})).http }))?.health).toBe(
      "error",
    );
  });
});

const messaging = (object: string, messaging: object[]) =>
  JSON.stringify({ object, entry: [{ id: "page-1", time: 1, messaging }] });

describe("Messenger and Instagram", () => {
  test("a text message, an image, a postback, quick reply and a location", () => {
    const batch = parseMessaging(
      messaging("page", [
        {
          sender: { id: "psid-1" },
          recipient: { id: "page-1" },
          timestamp: 1781688000000,
          message: { mid: "m.1", text: "السلام عليكم" },
        },
        {
          sender: { id: "psid-1" },
          timestamp: 1781688001000,
          message: { mid: "m.2", attachments: [{ type: "image", payload: { url: "https://cdn.example/a.jpg" } }] },
        },
        {
          sender: { id: "psid-1" },
          timestamp: 1781688002000,
          postback: { mid: "m.3", title: "ابدأ", payload: "GET_STARTED" },
        },
        {
          sender: { id: "psid-1" },
          timestamp: 1781688003000,
          message: { mid: "m.4", text: "تأكيد", quick_reply: { payload: "CONFIRM" }, reply_to: { mid: "m.OURS" } },
        },
        {
          sender: { id: "psid-1" },
          timestamp: 1781688004000,
          message: {
            mid: "m.5",
            attachments: [{ type: "location", payload: { coordinates: { lat: 30.1, long: 31.2 } } }],
          },
        },
      ]),
      "page",
    );
    const [text, image, postback, quick, location] = batch.messages.map((m) => m.message);
    expect(text).toMatchObject({ kind: "text", body: "السلام عليكم", providerMessageId: "m.1" });
    expect(image).toMatchObject({ kind: "image" });
    expect(image?.attachments[0]).toMatchObject({ url: "https://cdn.example/a.jpg" });
    expect(postback).toMatchObject({ kind: "interactive", body: "ابدأ", payload: { postback: "GET_STARTED" } });
    expect(quick).toMatchObject({ payload: { quickReply: "CONFIRM" }, replyToProviderId: "m.OURS" });
    expect(location).toMatchObject({ kind: "location", payload: { latitude: 30.1, longitude: 31.2 } });
  });

  test("an echo from the page itself is kept as an echo, delivery and read are statuses", () => {
    const batch = parseMessaging(
      messaging("page", [
        {
          sender: { id: "page-1" },
          recipient: { id: "psid-1" },
          timestamp: 1000,
          message: { mid: "m.echo", is_echo: true, text: "رديت من التطبيق" },
        },
        { sender: { id: "psid-1" }, timestamp: 2000, delivery: { mids: ["m.OURS"], watermark: 2000 } },
        { sender: { id: "psid-1" }, timestamp: 3000, read: { watermark: 3000 } },
      ]),
      "page",
    );
    expect(batch.messages).toHaveLength(0);
    expect(batch.echoes[0]).toMatchObject({ to: { externalId: "psid-1" }, message: { body: "رديت من التطبيق" } });
    expect(batch.statuses).toEqual([{ providerMessageId: "m.OURS", state: "delivered", at: new Date(2000) }]);
    expect(batch.readWatermarks).toEqual([{ customerExternalId: "psid-1", watermark: new Date(3000) }]);
  });

  test("a page body is ignored by Instagram and the reverse, and junk parses to nothing", () => {
    const body = messaging("page", [{ sender: { id: "1" }, timestamp: 1, message: { mid: "m", text: "x" } }]);
    expect(parseMessaging(body, "instagram").messages).toEqual([]);
    expect(parseMessaging("nope", "page").messages).toEqual([]);
    expect(
      instagramDriver.parse(
        request(
          messaging("instagram", [{ sender: { id: "ig-1" }, timestamp: 1, message: { mid: "ig.1", text: "hi" } }]),
        ),
        { secrets: {}, settings: {} },
      ).messages,
    ).toHaveLength(1);
  });

  const ctx = (http: ReturnType<typeof recorder>["http"]) => ({
    secrets: { accessToken: "tok" },
    settings: { accountId: "page-1" },
    http,
  });

  test("a reply goes to the page's messages endpoint, tagged HUMAN_AGENT outside the 24 hours", async () => {
    const r = recorder(ok({ recipient_id: "psid-1", message_id: "m.SENT" }));
    expect(await messengerDriver.send(cmd({ to: "psid-1" }), ctx(r.http))).toEqual({
      outcome: "sent",
      providerMessageId: "m.SENT",
    });
    await messengerDriver.send(cmd({ to: "psid-1", humanAgentTag: true }), ctx(r.http));
    expect(r.calls[0]?.url).toBe("https://graph.facebook.com/v23.0/page-1/messages");
    expect(JSON.parse(r.calls[0]?.body ?? "{}")).toMatchObject({
      recipient: { id: "psid-1" },
      messaging_type: "RESPONSE",
      message: { text: "أهلا بيك" },
    });
    expect(JSON.parse(r.calls[1]?.body ?? "{}")).toMatchObject({ messaging_type: "MESSAGE_TAG", tag: "HUMAN_AGENT" });
  });

  test("options become quick replies (titles up to 20 characters), media becomes an attachment", async () => {
    const r = recorder(ok({ message_id: "m" }));
    await instagramDriver.send(
      cmd({
        to: "ig-1",
        options: [
          { label: "أيوه", value: "yes" },
          { label: "x".repeat(21), value: "long" },
        ],
      }),
      ctx(r.http),
    );
    await instagramDriver.send(
      cmd({ to: "ig-1", kind: "image", media: { url: "https://files.example/a.jpg" } }),
      ctx(r.http),
    );
    expect(JSON.parse(r.calls[0]?.body ?? "{}").message.quick_replies).toEqual([
      { content_type: "text", title: "أيوه", payload: "yes" },
    ]);
    expect(JSON.parse(r.calls[1]?.body ?? "{}").message.attachment).toMatchObject({
      type: "image",
      payload: { url: "https://files.example/a.jpg" },
    });
  });

  test("the 24-hour rule is mapped, a missing configuration is explained, a timeout is unknown", async () => {
    expect(
      await messengerDriver.send(
        cmd(),
        ctx(recorder(fail(400, { code: 10, error_subcode: 2018278, message: "outside window" })).http),
      ),
    ).toMatchObject({ outcome: "rejected", code: "window_closed" });
    expect(await messengerDriver.send(cmd(), { secrets: {}, settings: {}, http: recorder(ok({})).http })).toMatchObject(
      { code: "channel_not_configured" },
    );
    expect(await messengerDriver.send(cmd(), ctx(recorder(new Error("timeout")).http))).toMatchObject({
      outcome: "unknown",
    });
    expect((await messengerDriver.health?.(ctx(recorder(ok({ name: "Page" })).http)))?.health).toBe("healthy");
    expect((await instagramDriver.health?.(ctx(recorder(fail(400, { code: 190 })).http)))?.health).toBe("error");
  });
});

describe("WhatsApp media", () => {
  const link = "https://lookaside.fbsbx.com/whatsapp_business/attachments/?mid=1";
  const run = (answer: { status: number; text: string }, file: Awaited<ReturnType<DownloadPort>>) => {
    const downloads: Parameters<DownloadPort>[0][] = [];
    const result = whatsappDriver.fetchMedia?.("media-1", {
      secrets: { accessToken: "tok-canary" },
      settings: { phoneNumberId: "109" },
      http: async () => ({ headers: {}, ...answer }),
      download: async (r) => {
        downloads.push(r);
        return file;
      },
    });
    return { result, downloads };
  };
  const bytes = new Uint8Array([1, 2]);

  test("the id becomes a short-lived link, downloaded with the token", async () => {
    const { result, downloads } = run(
      { status: 200, text: JSON.stringify({ url: link, mime_type: "audio/ogg; codecs=opus" }) },
      { status: 200, mimeType: "application/octet-stream", bytes },
    );
    expect(await result).toEqual({ ok: true, bytes, mimeType: "audio/ogg; codecs=opus" });
    expect(downloads).toEqual([{ url: link, headers: { authorization: "Bearer tok-canary" } }]);
  });

  test.each([
    "https://evil.test/file",
    "https://fbsbx.com.evil.test/file",
    "http://lookaside.fbsbx.com/file",
    "not a url",
  ])("the token is never sent to %s", async (url) => {
    const { result, downloads } = run(
      { status: 200, text: JSON.stringify({ url }) },
      { status: 200, mimeType: null, bytes },
    );
    expect(await result).toMatchObject({ ok: false, retry: false });
    expect(downloads).toEqual([]);
  });

  test("an expired id is final, a busy provider is tried again, a dead token says so", async () => {
    const error = (status: number, code: number) =>
      run({ status, text: JSON.stringify({ error: { code } }) }, { status: 200, mimeType: null, bytes }).result;
    expect(await error(400, 100)).toEqual({ ok: false, code: "expired", retry: false });
    expect(await error(500, 2)).toEqual({ ok: false, code: "unavailable", retry: true });
    expect(await error(401, 190)).toEqual({ ok: false, code: "not_configured", retry: false });
  });
});

describe("WhatsApp templates", () => {
  test("every page is read by cursor, and the token stays in the header", async () => {
    const urls: string[] = [];
    const page = (id: string, next?: string) =>
      JSON.stringify({
        data: [{ id, name: `t${id}`, language: "ar", category: "UTILITY", status: "APPROVED", components: [] }],
        paging: next ? { next: "https://graph.facebook.com/x?access_token=leak", cursors: { after: next } } : {},
      });
    const result = await whatsappDriver.listTemplates?.({
      secrets: { accessToken: "tok-canary" },
      settings: { businessAccountId: "555" },
      http: async (r) => {
        urls.push(r.url);
        return { status: 200, headers: {}, text: urls.length === 1 ? page("1", "CUR") : page("2") };
      },
    });
    expect(result).toMatchObject({ ok: true, templates: [{ name: "t1", status: "approved" }, { name: "t2" }] });
    expect(urls[1]).toContain("after=CUR");
    expect(urls.join()).not.toMatch(/tok-canary|leak/);
  });

  test("without the account id nothing is called", async () => {
    const result = await whatsappDriver.listTemplates?.({
      secrets: { accessToken: "t" },
      settings: {},
      http: async () => {
        throw new Error("must not be called");
      },
    });
    expect(result).toMatchObject({ ok: false, code: "not_configured" });
  });

  test("named values are sent with their names", async () => {
    let sent = "";
    await whatsappDriver.send(
      {
        to: "2010",
        clientKey: "k",
        messageId: "m",
        kind: "template",
        body: "",
        template: { name: "order", language: "en", params: ["A-1"], names: ["order_number"] },
      },
      {
        secrets: { accessToken: "t" },
        settings: { phoneNumberId: "109" },
        http: async (r) => {
          sent = r.body ?? "";
          return { status: 200, headers: {}, text: "{}" };
        },
      },
    );
    expect(JSON.parse(sent).template.components[0].parameters).toEqual([
      { type: "text", parameter_name: "order_number", text: "A-1" },
    ]);
  });
});

test("a file past the limit is told apart from a failed download", async () => {
  const port = (title: string) =>
    egressDownload({
      egressUrl: "http://egress",
      egressToken: "t",
      workspaceId: "ws",
      fetchImpl: async () => new Response(JSON.stringify({ code: "fetch_failed", title }), { status: 502 }),
    })({ url: "https://x.test/f" });
  await expect(port("x.test: the response is larger than 16 MB")).rejects.toBeInstanceOf(DownloadTooLarge);
  await expect(port("x.test: the response ended early")).rejects.not.toBeInstanceOf(DownloadTooLarge);
});
