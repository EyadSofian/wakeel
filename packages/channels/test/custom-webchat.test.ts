import { describe, expect, test } from "vitest";
import {
  AVAILABLE_KINDS,
  customDriver,
  driverFor,
  egressHttp,
  type HttpRequest,
  hmacHex,
  originAllowed,
  parseCustom,
  signVisitorToken,
  signWakeelBody,
  simulatorDriver,
  verifyVisitorToken,
  verifyWakeelSignature,
  webChatDriver,
} from "../src/index";

const NOW = 1_781_688_000;
const req = (
  rawBody: string,
  headers: Record<string, string | undefined> = {},
  query: Record<string, string | undefined> = {},
) => ({ method: "POST", rawBody, headers, query });

describe("custom integration", () => {
  const secret = "whsec_canary";
  const body = JSON.stringify({
    contact: { id: "crm-77", name: "مي", phone: "+201012345678" },
    message: { id: "ext-1", type: "text", text: "مرحبا" },
  });

  test("a signed request passes; a tampered, stale, or unsigned one does not", () => {
    customDriver.nowSeconds = () => NOW;
    const ctx = { secrets: { signingKey: secret }, settings: {} };
    expect(customDriver.verify(req(body, { "x-wakeel-signature": signWakeelBody(secret, body, NOW) }), ctx)).toEqual({
      ok: true,
    });
    expect(
      customDriver.verify(req(`${body} `, { "x-wakeel-signature": signWakeelBody(secret, body, NOW) }), ctx),
    ).toMatchObject({ ok: false });
    expect(
      customDriver.verify(req(body, { "x-wakeel-signature": signWakeelBody(secret, body, NOW - 301) }), ctx),
    ).toMatchObject({ ok: false });
    expect(customDriver.verify(req(body), ctx)).toMatchObject({ ok: false, code: "channel_signature_invalid" });
    expect(customDriver.verify(req(body), { secrets: {}, settings: {} })).toMatchObject({
      code: "channel_unavailable",
    });
  });

  test("two signatures during a rotation: either secret's passes", () => {
    const header = `t=${NOW},v1=${hmacHex("old", `${NOW}.${body}`)},v1=${hmacHex(secret, `${NOW}.${body}`)}`;
    expect(verifyWakeelSignature(secret, body, header, NOW)).toBe(true);
    expect(verifyWakeelSignature("other", body, header, NOW)).toBe(false);
    expect(verifyWakeelSignature(secret, body, "garbage", NOW)).toBe(false);
  });

  test("a single message, a batch with statuses, and invalid bodies", () => {
    const one = parseCustom(body);
    expect(one.messages[0]).toMatchObject({
      from: { externalId: "crm-77", name: "مي", phone: "+201012345678" },
      message: { providerMessageId: "ext-1", kind: "text", body: "مرحبا" },
    });
    const many = parseCustom(
      JSON.stringify({
        items: [
          {
            contact: { id: "a" },
            message: { id: "1", type: "image", url: "https://x.example/a.png", mimeType: "image/png", text: "صورة" },
          },
          {
            contact: { id: "b" },
            message: { id: "2", type: "location", latitude: 30, longitude: 31, timestamp: 1_781_688_000 },
          },
        ],
        statuses: [
          { messageId: "ours", status: "delivered" },
          { messageId: "ours2", status: "failed", error: "no such user" },
        ],
      }),
    );
    expect(many.messages[0]?.message.attachments[0]).toMatchObject({
      url: "https://x.example/a.png",
      mimeType: "image/png",
    });
    expect(many.messages[1]?.message).toMatchObject({ kind: "location", payload: { latitude: 30, longitude: 31 } });
    expect(many.messages[1]?.message.sentAt.toISOString()).toBe("2026-06-17T09:20:00.000Z");
    expect(many.statuses.map((s) => s.state)).toEqual(["delivered", "failed"]);
    for (const bad of ["nope", "{}", JSON.stringify({ contact: {}, message: {} })])
      expect(parseCustom(bad).messages).toEqual([]);
  });

  const out = (response: { status: number; text: string } | Error) => {
    const calls: HttpRequest[] = [];
    return {
      calls,
      ctx: {
        secrets: { signingKey: secret },
        settings: { outboundUrl: "https://crm.example/hook" },
        http: async (r: HttpRequest) => {
          calls.push(r);
          if (response instanceof Error) throw response;
          return { status: response.status, headers: {}, text: response.text };
        },
      },
    };
  };
  const cmd = { to: "crm-77", clientKey: "k-1", kind: "text" as const, body: "أهلا", messageId: "imsg_9" };

  test("a reply is posted signed to the saved address and its id is kept", async () => {
    customDriver.nowSeconds = () => NOW;
    const o = out({ status: 200, text: JSON.stringify({ id: "crm-msg-1" }) });
    expect(await customDriver.send(cmd, o.ctx)).toEqual({ outcome: "sent", providerMessageId: "crm-msg-1" });
    const call = o.calls[0];
    expect(call?.url).toBe("https://crm.example/hook");
    expect(call?.headers?.["x-wakeel-signature"]).toBe(signWakeelBody(secret, call?.body ?? "", NOW));
    expect(call?.headers?.["idempotency-key"]).toBe("k-1");
    expect(JSON.parse(call?.body ?? "{}")).toMatchObject({
      event: "message",
      to: "crm-77",
      text: "أهلا",
      messageId: "imsg_9",
    });
  });

  test.each([
    [{ status: 204, text: "" }, "sent"],
    [{ status: 400, text: "" }, "rejected"],
    [{ status: 429, text: "" }, "retry_later"],
    [{ status: 502, text: "" }, "retry_later"],
    [new Error("ECONNRESET"), "unknown"],
  ] as const)("answer %# is %s", async (response, outcome) => {
    expect((await customDriver.send(cmd, out(response).ctx)).outcome).toBe(outcome);
  });

  test("an address that is not HTTPS is refused before anything is sent", async () => {
    const o = out({ status: 200, text: "" });
    expect(
      await customDriver.send(cmd, { ...o.ctx, settings: { outboundUrl: "http://crm.example/hook" } }),
    ).toMatchObject({ outcome: "rejected", code: "channel_not_configured" });
    expect(o.calls).toHaveLength(0);
  });
});

describe("web chat", () => {
  const secret = "web-secret";
  test("a visitor token is bound to its channel and visitor, and expires", () => {
    const token = signVisitorToken(secret, "chn_a", "vis-1", NOW);
    expect(verifyVisitorToken(secret, "chn_a", token, NOW + 100)).toEqual({ ok: true, visitorId: "vis-1" });
    expect(verifyVisitorToken(secret, "chn_b", token, NOW + 100)).toEqual({ ok: false });
    expect(verifyVisitorToken("other", "chn_a", token, NOW + 100)).toEqual({ ok: false });
    expect(verifyVisitorToken(secret, "chn_a", token, NOW + 31 * 86_400)).toEqual({ ok: false });
    expect(verifyVisitorToken(secret, "chn_a", `${token}x`, NOW)).toEqual({ ok: false });
    expect(verifyVisitorToken(secret, "chn_a", "a.b", NOW)).toEqual({ ok: false });
    expect(verifyVisitorToken(secret, "chn_a", undefined, NOW)).toEqual({ ok: false });
  });

  // ADR-129: closed by default. No list means no website, not every website.
  test("origins: only an exact match on the channel's list; an empty or missing list allows none", () => {
    expect(originAllowed("https://x.example", [])).toBe(false);
    expect(originAllowed("https://x.example", undefined)).toBe(false);
    expect(originAllowed(undefined, undefined)).toBe(false);
    expect(originAllowed("null", ["https://x.example"])).toBe(false);
    expect(originAllowed("https://x.example", ["https://x.example"])).toBe(true);
    expect(originAllowed("https://evil.example", ["https://x.example"])).toBe(false);
    expect(originAllowed(undefined, ["https://x.example"])).toBe(false);
  });

  test("verify needs the token and the origin; parse takes the visitor from the header, not the body", () => {
    webChatDriver.nowSeconds = () => NOW;
    const token = signVisitorToken(secret, "chn_a", "vis-1", NOW);
    const ctx = { secrets: { signingKey: secret }, settings: { origins: ["https://x.example"] } };
    const q = { channelId: "chn_a" };
    expect(
      webChatDriver.verify(req("", { authorization: `Bearer ${token}`, origin: "https://x.example" }, q), ctx),
    ).toEqual({ ok: true });
    expect(
      webChatDriver.verify(req("", { authorization: `Bearer ${token}`, origin: "https://evil.example" }, q), ctx),
    ).toMatchObject({ ok: false });
    expect(
      webChatDriver.verify(req("", { authorization: "Bearer nope", origin: "https://x.example" }, q), ctx),
    ).toMatchObject({ ok: false });
    expect(webChatDriver.verify(req(""), { secrets: {}, settings: {} })).toMatchObject({ code: "channel_unavailable" });

    const batch = webChatDriver.parse(
      req(
        JSON.stringify({ clientId: "client-0001", text: "  مرحبا  ", name: "مي", visitorId: "spoofed" }),
        { "x-visitor-id": "vis-1" },
        q,
      ),
      ctx,
    );
    expect(batch.messages[0]).toMatchObject({
      from: { externalId: "vis-1", name: "مي" },
      message: { providerMessageId: "web:client-0001", body: "مرحبا" },
    });
    expect(webChatDriver.parse(req("{}", { "x-visitor-id": "vis-1" }, q), ctx).messages).toEqual([]);
    expect(
      webChatDriver.parse(req(JSON.stringify({ clientId: "client-0001", text: "x" }), {}, q), ctx).messages,
    ).toEqual([]);
  });

  test("a reply is sent the moment it is stored; the simulator the same", async () => {
    const c = { to: "vis-1", clientKey: "k", kind: "text" as const, body: "hi", messageId: "imsg_1" };
    const ctx = { secrets: {}, settings: {}, http: async () => ({ status: 200, headers: {}, text: "" }) };
    expect(await webChatDriver.send(c, ctx)).toEqual({ outcome: "sent", providerMessageId: "imsg_1" });
    expect(await simulatorDriver.send(c, ctx)).toEqual({ outcome: "sent", providerMessageId: "imsg_1" });
    expect(simulatorDriver.verify(req(""), { secrets: {}, settings: {} })).toEqual({ ok: true });
    expect(simulatorDriver.parse(req(""), { secrets: {}, settings: {} }).messages).toEqual([]);
  });
});

describe("registry and egress", () => {
  test("built kinds have drivers; Telegram and email do not yet", () => {
    expect(AVAILABLE_KINDS.sort()).toEqual(["custom", "instagram", "messenger", "simulator", "web_chat", "whatsapp"]);
    expect(driverFor("telegram")).toBeUndefined();
    expect(driverFor("whatsapp")?.kind).toBe("whatsapp");
  });

  test("egressHttp posts to /v1/fetch with the token, and returns the upstream answer", async () => {
    let seen: { url: string; init: RequestInit } | undefined;
    const http = egressHttp({
      egressUrl: "https://egress.internal/",
      egressToken: "tok",
      workspaceId: "ws_1",
      fetchImpl: (async (url: string, init: RequestInit) => {
        seen = { url, init };
        return new Response(
          JSON.stringify({
            status: 201,
            headers: [["Content-Type", "application/json"]],
            body: Buffer.from('{"ok":1}').toString("base64"),
          }),
          { status: 200 },
        );
      }) as typeof fetch,
    });
    const response = await http({
      method: "POST",
      url: "https://graph.facebook.com/x",
      headers: { a: "b" },
      body: "{}",
    });
    expect(response).toEqual({ status: 201, headers: { "content-type": "application/json" }, text: '{"ok":1}' });
    expect(seen?.url).toBe("https://egress.internal/v1/fetch");
    expect(JSON.parse(String(seen?.init.body))).toMatchObject({
      workspaceId: "ws_1",
      url: "https://graph.facebook.com/x",
      method: "POST",
      redirect: "manual",
    });
  });

  test("an egress refusal is thrown, so the driver reports unknown rather than rejected", async () => {
    const http = egressHttp({
      egressUrl: "https://e",
      egressToken: "t",
      workspaceId: "ws_1",
      fetchImpl: (async () => new Response("blocked", { status: 403 })) as typeof fetch,
    });
    await expect(http({ method: "GET", url: "http://10.0.0.1" })).rejects.toMatchObject({
      name: "EgressRefusal",
      status: 403,
    });
  });
});
