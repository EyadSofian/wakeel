import { z } from "zod";
import { hmacHex, safeEqual } from "./crypto";
import { type ChannelDriver, emptyBatch, type ParsedBatch, type RawRequest } from "./types";

/**
 * The website chat widget (ADR-114 §7). A visitor is anonymous until they give a name, phone or
 * email. The widget holds a signed token naming the channel and the visitor; the server never
 * trusts a visitor id from the body. Replies are not pushed anywhere: the widget reads them, so
 * "sending" a reply is just making it readable, and the widget's next read marks it delivered.
 */

export const VISITOR_TOKEN_DAYS = 30;

interface TokenPayload {
  c: string;
  v: string;
  exp: number;
}

const b64 = (value: string) => Buffer.from(value, "utf8").toString("base64url");

export function signVisitorToken(secret: string, channelId: string, visitorId: string, nowSeconds: number): string {
  const payload = b64(
    JSON.stringify({
      c: channelId,
      v: visitorId,
      exp: nowSeconds + VISITOR_TOKEN_DAYS * 86_400,
    } satisfies TokenPayload),
  );
  return `${payload}.${hmacHex(secret, payload)}`;
}

export function verifyVisitorToken(
  secret: string,
  channelId: string,
  token: string | undefined,
  nowSeconds: number,
): { ok: true; visitorId: string } | { ok: false } {
  if (!token) return { ok: false };
  const [payload, signature] = token.split(".");
  if (!payload || !signature || !safeEqual(signature, hmacHex(secret, payload))) return { ok: false };
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as TokenPayload;
    if (data.c !== channelId || data.exp < nowSeconds || typeof data.v !== "string") return { ok: false };
    return { ok: true, visitorId: data.v };
  } catch {
    return { ok: false };
  }
}

/** Whether an `Origin` header is allowed by the channel's list. An empty list allows any origin. */
export function originAllowed(origin: string | undefined, allowed: unknown): boolean {
  const list = Array.isArray(allowed) ? allowed.filter((o): o is string => typeof o === "string") : [];
  if (list.length === 0) return true;
  return origin !== undefined && list.includes(origin);
}

export const WebChatMessage = z.object({
  clientId: z.string().min(8).max(100),
  text: z.string().trim().min(1).max(4096),
  name: z.string().trim().max(200).optional(),
  email: z.string().trim().max(254).optional(),
  phone: z.string().trim().max(32).optional(),
});
export type WebChatMessage = z.infer<typeof WebChatMessage>;

const bearer = (request: RawRequest): string | undefined =>
  request.headers["authorization"]?.replace(/^Bearer\s+/i, "");

export const webChatDriver: ChannelDriver & { nowSeconds: () => number; channelId?: string } = {
  kind: "web_chat",
  nowSeconds: () => Math.floor(Date.now() / 1000),
  verify(request, ctx) {
    const secret = ctx.secrets["signingKey"];
    const channelId = request.query["channelId"];
    if (!secret || !channelId) return { ok: false, code: "channel_unavailable" };
    if (!originAllowed(request.headers["origin"], ctx.settings["origins"]))
      return { ok: false, code: "channel_signature_invalid" };
    return verifyVisitorToken(secret, channelId, bearer(request), webChatDriver.nowSeconds()).ok
      ? { ok: true }
      : { ok: false, code: "channel_signature_invalid" };
  },
  parse(request): ParsedBatch {
    const batch = emptyBatch();
    const channelId = request.query["channelId"];
    const visitor = request.headers["x-visitor-id"];
    if (!channelId || !visitor) return batch;
    let body: WebChatMessage;
    try {
      body = WebChatMessage.parse(JSON.parse(request.rawBody));
    } catch {
      return batch;
    }
    batch.messages.push({
      from: {
        externalId: visitor,
        ...(body.name ? { name: body.name } : {}),
        ...(body.email ? { email: body.email } : {}),
        ...(body.phone ? { phone: body.phone } : {}),
      },
      message: {
        providerMessageId: `web:${body.clientId}`,
        kind: "text",
        body: body.text,
        payload: {},
        sentAt: new Date(),
        attachments: [],
      },
    });
    return batch;
  },
  async send(cmd) {
    // The reply is readable as soon as it is stored; the widget's poll marks it delivered.
    return { outcome: "sent", providerMessageId: cmd.messageId };
  },
};
