import { createHmac } from "node:crypto";
import { z } from "zod";
import { hmacHex, safeEqual } from "./crypto";
import {
  type ChannelDriver,
  type DriverContext,
  emptyBatch,
  type OutboundCommand,
  type ParsedAttachment,
  type ParsedBatch,
  type ParsedInbound,
  type RawRequest,
  type SendResult,
} from "./types";

/**
 * Custom integration: any system can be a channel. It posts customers' messages to
 * `/hooks/custom/v1/<channel id>` with the same signature scheme Wakeelk uses for its own webhooks
 * (`X-Wakeel-Signature: t=<unix>,v1=<hmac>`), and receives the replies at the HTTPS address saved
 * in the channel, signed the same way. This is how a team connects a channel Wakeelk has no driver
 * for, an in-house app, or another inbox.
 */

const TOLERANCE_SECONDS = 300;

const Contact = z.object({
  id: z.string().min(1).max(255),
  name: z.string().max(200).optional(),
  phone: z.string().max(32).optional(),
  email: z.string().max(254).optional(),
  username: z.string().max(255).optional(),
});

const InboundMessage = z.object({
  id: z.string().min(1).max(512),
  type: z.enum(["text", "image", "video", "audio", "file", "location"]).default("text"),
  text: z.string().max(20_000).optional(),
  url: z.url().optional(),
  fileName: z.string().max(255).optional(),
  mimeType: z.string().max(255).optional(),
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
  replyTo: z.string().max(512).optional(),
  timestamp: z.union([z.number(), z.string()]).optional(),
});

const Item = z.object({ contact: Contact, message: InboundMessage });
const Status = z.object({
  messageId: z.string().min(1).max(512),
  status: z.enum(["sent", "delivered", "read", "failed"]),
  error: z.string().max(1000).optional(),
});
// The single-message form is tried first: the batch form accepts any object (all its keys default).
const Body = z.union([
  Item.transform((item) => ({ items: [item], statuses: [] as z.infer<typeof Status>[] })),
  z.object({ items: z.array(Item).max(100).default([]), statuses: z.array(Status).max(100).default([]) }),
]);

export function verifyWakeelSignature(
  secret: string,
  rawBody: string,
  header: string | undefined,
  nowSeconds: number,
): boolean {
  if (!header) return false;
  const parts = Object.fromEntries(header.split(",").map((p) => p.trim().split("=", 2) as [string, string]));
  const t = Number(parts["t"]);
  if (!Number.isFinite(t) || Math.abs(nowSeconds - t) > TOLERANCE_SECONDS) return false;
  const expected = hmacHex(secret, `${t}.${rawBody}`);
  // During a secret rotation a sender may send several v1= entries; any match passes.
  return header
    .split(",")
    .map((p) => p.trim())
    .filter((p) => p.startsWith("v1="))
    .some((p) => safeEqual(p.slice(3), expected));
}

export const signWakeelBody = (secret: string, rawBody: string, nowSeconds: number): string =>
  `t=${nowSeconds},v1=${createHmac("sha256", secret).update(`${nowSeconds}.${rawBody}`, "utf8").digest("hex")}`;

function toParsed(item: z.infer<typeof Item>): ParsedInbound {
  const m = item.message;
  const attachments: ParsedAttachment[] =
    m.url && m.type !== "text" && m.type !== "location"
      ? [
          {
            mimeType: m.mimeType ?? "application/octet-stream",
            url: m.url,
            ...(m.fileName ? { fileName: m.fileName } : {}),
          },
        ]
      : [];
  const ts =
    m.timestamp === undefined
      ? Date.now()
      : typeof m.timestamp === "number"
        ? m.timestamp < 1e12
          ? m.timestamp * 1000
          : m.timestamp
        : Date.parse(m.timestamp);
  return {
    from: {
      externalId: item.contact.id,
      ...(item.contact.name ? { name: item.contact.name } : {}),
      ...(item.contact.phone ? { phone: item.contact.phone } : {}),
      ...(item.contact.email ? { email: item.contact.email } : {}),
      ...(item.contact.username ? { username: item.contact.username } : {}),
    },
    message: {
      providerMessageId: m.id,
      kind: m.type,
      body: m.text ?? null,
      payload:
        m.type === "location" && m.latitude !== undefined && m.longitude !== undefined
          ? { latitude: m.latitude, longitude: m.longitude }
          : {},
      ...(m.replyTo ? { replyToProviderId: m.replyTo } : {}),
      sentAt: new Date(Number.isFinite(ts) ? ts : Date.now()),
      attachments,
    },
  };
}

export function parseCustom(rawBody: string): ParsedBatch {
  const batch = emptyBatch();
  let json: unknown;
  try {
    json = JSON.parse(rawBody);
  } catch {
    return batch;
  }
  const parsed = Body.safeParse(json);
  if (!parsed.success) return batch;
  for (const item of parsed.data.items) batch.messages.push(toParsed(item));
  for (const s of parsed.data.statuses) {
    batch.statuses.push({
      providerMessageId: s.messageId,
      state: s.status,
      at: new Date(),
      ...(s.error ? { errorDetail: s.error } : {}),
    });
  }
  return batch;
}

export const customDriver: ChannelDriver & { nowSeconds: () => number } = {
  kind: "custom",
  nowSeconds: () => Math.floor(Date.now() / 1000),
  verify(request: RawRequest, ctx) {
    const secret = ctx.secrets["signingKey"];
    if (!secret) return { ok: false, code: "channel_unavailable" };
    return verifyWakeelSignature(
      secret,
      request.rawBody,
      request.headers["x-wakeel-signature"],
      customDriver.nowSeconds(),
    )
      ? { ok: true }
      : { ok: false, code: "channel_signature_invalid" };
  },
  parse: (request) => parseCustom(request.rawBody),
  async send(cmd: OutboundCommand, ctx: DriverContext): Promise<SendResult> {
    const url = ctx.settings["outboundUrl"];
    const secret = ctx.secrets["signingKey"];
    if (typeof url !== "string" || !url.startsWith("https://") || !secret) {
      return {
        outcome: "rejected",
        code: "channel_not_configured",
        detail: "Add an HTTPS address for replies in the channel settings.",
      };
    }
    const payload = JSON.stringify({
      event: "message",
      messageId: cmd.messageId,
      to: cmd.to,
      type: cmd.kind,
      text: cmd.body,
      ...(cmd.media ? { media: cmd.media } : {}),
      ...(cmd.location ? { location: cmd.location } : {}),
      ...(cmd.options?.length ? { options: cmd.options } : {}),
      ...(cmd.replyToProviderId ? { replyTo: cmd.replyToProviderId } : {}),
      clientKey: cmd.clientKey,
      timestamp: new Date().toISOString(),
    });
    try {
      const response = await ctx.http({
        method: "POST",
        url,
        headers: {
          "content-type": "application/json",
          "x-wakeel-signature": signWakeelBody(secret, payload, customDriver.nowSeconds()),
          "idempotency-key": cmd.clientKey,
        },
        body: payload,
        timeoutMs: 10_000,
      });
      if (response.status >= 200 && response.status < 300) {
        let id: string | null = null;
        try {
          const json = JSON.parse(response.text) as { id?: unknown };
          if (typeof json.id === "string") id = json.id;
        } catch {
          // The receiver answered 2xx without a body: accepted.
        }
        return { outcome: "sent", providerMessageId: id ?? cmd.messageId };
      }
      const detail = `Your server answered ${response.status}.`;
      return response.status === 429 || response.status >= 500
        ? { outcome: "retry_later", code: "receiver_busy", detail }
        : { outcome: "rejected", code: "receiver_rejected", detail };
    } catch (error) {
      return { outcome: "unknown", detail: error instanceof Error ? error.message : "The request did not complete." };
    }
  },
};
