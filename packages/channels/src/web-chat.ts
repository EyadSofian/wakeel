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
  /** ADR-123: with a Chatwoot desk, the contact and conversation this visitor writes to. */
  d?: DeskIds;
}

/** The desk records a visitor token is bound to; signed, so a visitor cannot read another's. */
export interface DeskIds {
  contact: number;
  conversation?: number;
  /** Set when the contact came from a verified site identity. */
  verified?: boolean;
}

const b64 = (value: string) => Buffer.from(value, "utf8").toString("base64url");

export function signVisitorToken(
  secret: string,
  channelId: string,
  visitorId: string,
  nowSeconds: number,
  desk?: DeskIds,
): string {
  const payload = b64(
    JSON.stringify({
      c: channelId,
      v: visitorId,
      exp: nowSeconds + VISITOR_TOKEN_DAYS * 86_400,
      ...(desk ? { d: desk } : {}),
    } satisfies TokenPayload),
  );
  return `${payload}.${hmacHex(secret, payload)}`;
}

export function verifyVisitorToken(
  secret: string,
  channelId: string,
  token: string | undefined,
  nowSeconds: number,
): { ok: true; visitorId: string; desk?: DeskIds } | { ok: false } {
  if (!token) return { ok: false };
  const [payload, signature] = token.split(".");
  if (!payload || !signature || !safeEqual(signature, hmacHex(secret, payload))) return { ok: false };
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as TokenPayload;
    if (data.c !== channelId || data.exp < nowSeconds || typeof data.v !== "string") return { ok: false };
    const d = data.d;
    const desk =
      d && Number.isInteger(d.contact) && (d.conversation === undefined || Number.isInteger(d.conversation))
        ? {
            contact: d.contact,
            ...(d.conversation ? { conversation: d.conversation } : {}),
            ...(d.verified ? { verified: true } : {}),
          }
        : undefined;
    return { ok: true, visitorId: data.v, ...(desk ? { desk } : {}) };
  } catch {
    return { ok: false };
  }
}

/**
 * Whether an `Origin` header is on the channel's list of websites. ADR-129: closed by default, so an
 * empty or missing list allows no website (it used to allow every one, ADR-114 §7). The chat's own
 * shared page is same-origin and is let in by the caller, not here.
 */
export function originAllowed(origin: string | undefined, allowed: unknown): boolean {
  const list = Array.isArray(allowed) ? allowed.filter((o): o is string => typeof o === "string") : [];
  return origin !== undefined && list.includes(origin);
}

export const WebChatMessage = z.object({
  clientId: z.string().min(8).max(100),
  text: z.string().trim().min(1).max(4096),
  /** ADR-123 §3: where the visitor is, as their browser reports it. */
  page: z
    .object({ path: z.string().trim().min(1).max(500), title: z.string().trim().max(300).optional() })
    .optional()
    .catch(undefined),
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
