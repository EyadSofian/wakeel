import type { Json } from "@wakeel/contracts";
import { verifySha256Header } from "./crypto";
import { DEFAULT_GRAPH_HOST, DEFAULT_GRAPH_VERSION, graphPost } from "./graph";
import {
  type ChannelDriver,
  type DriverContext,
  emptyBatch,
  type OutboundCommand,
  type ParsedAttachment,
  type ParsedBatch,
  type SendResult,
  type Settings,
} from "./types";
import { metaHandshake } from "./whatsapp";

/**
 * Messenger and Instagram direct messages share Meta's messaging webhook and send API. They differ
 * in the `object` ("page" or "instagram") and in the send path; the 24-hour window and the 7-day
 * HUMAN_AGENT tag window are the same (ADR-114 §5).
 */

interface MessagingEvent {
  sender?: { id?: string };
  recipient?: { id?: string };
  timestamp?: number;
  message?: {
    mid?: string;
    text?: string;
    is_echo?: boolean;
    reply_to?: { mid?: string };
    quick_reply?: { payload?: string };
    attachments?: { type?: string; payload?: { url?: string; coordinates?: { lat?: number; long?: number } } }[];
  };
  postback?: { mid?: string; title?: string; payload?: string };
  delivery?: { mids?: string[]; watermark?: number };
  read?: { watermark?: number };
}

const KIND: Record<string, "image" | "video" | "audio" | "file" | undefined> = {
  image: "image",
  video: "video",
  audio: "audio",
  file: "file",
};
const MIME: Record<string, string> = {
  image: "image/*",
  video: "video/*",
  audio: "audio/*",
  file: "application/octet-stream",
};

export function parseMessaging(rawBody: string, expectedObject: "page" | "instagram"): ParsedBatch {
  const batch = emptyBatch();
  let root: { object?: string; entry?: { id?: string; messaging?: MessagingEvent[] }[] };
  try {
    root = JSON.parse(rawBody);
  } catch {
    return batch;
  }
  if (root.object !== expectedObject) return batch;
  for (const entry of root.entry ?? []) {
    for (const ev of entry.messaging ?? []) {
      const at = new Date(ev.timestamp ?? Date.now());
      if (ev.delivery?.mids) {
        for (const mid of ev.delivery.mids) batch.statuses.push({ providerMessageId: mid, state: "delivered", at });
      }
      if (ev.read?.watermark && ev.sender?.id) {
        batch.readWatermarks.push({ customerExternalId: ev.sender.id, watermark: new Date(ev.read.watermark) });
      }
      if (ev.postback && ev.sender?.id) {
        batch.messages.push({
          from: { externalId: ev.sender.id },
          message: {
            providerMessageId: ev.postback.mid ?? `postback:${ev.sender.id}:${ev.timestamp ?? 0}`,
            kind: "interactive",
            body: ev.postback.title ?? null,
            payload: { postback: ev.postback.payload ?? ev.postback.title ?? "" },
            sentAt: at,
            attachments: [],
          },
        });
        continue;
      }
      const m = ev.message;
      if (!m?.mid) continue;
      const attachments: ParsedAttachment[] = [];
      let location: Record<string, Json> | undefined;
      for (const a of m.attachments ?? []) {
        const kind = a.type ? KIND[a.type] : undefined;
        if (kind && a.payload?.url)
          attachments.push({ mimeType: MIME[kind] ?? "application/octet-stream", url: a.payload.url });
        else if (
          a.type === "location" &&
          a.payload?.coordinates?.lat !== undefined &&
          a.payload.coordinates.long !== undefined
        ) {
          location = { latitude: a.payload.coordinates.lat, longitude: a.payload.coordinates.long };
        }
      }
      const kind = location
        ? "location"
        : attachments.length > 0
          ? attachments[0]?.mimeType.startsWith("image")
            ? "image"
            : attachments[0]?.mimeType.startsWith("video")
              ? "video"
              : attachments[0]?.mimeType.startsWith("audio")
                ? "audio"
                : "file"
          : "text";
      const parsed = {
        providerMessageId: m.mid,
        kind: kind as "text" | "image" | "video" | "audio" | "file" | "location",
        body: m.text ?? null,
        payload: {
          ...(location ?? {}),
          ...(m.quick_reply?.payload ? { quickReply: m.quick_reply.payload } : {}),
        } as Record<string, Json>,
        ...(m.reply_to?.mid ? { replyToProviderId: m.reply_to.mid } : {}),
        sentAt: at,
        attachments,
      };
      if (m.is_echo) {
        // The page or account sent this from the Meta app itself: keep it in the thread, never re-send.
        if (ev.recipient?.id) batch.echoes.push({ to: { externalId: ev.recipient.id }, message: parsed });
        continue;
      }
      if (ev.sender?.id) batch.messages.push({ from: { externalId: ev.sender.id }, message: parsed });
    }
  }
  return batch;
}

const base = (settings: Settings) =>
  `https://${typeof settings["graphHost"] === "string" ? settings["graphHost"] : DEFAULT_GRAPH_HOST}/${typeof settings["graphVersion"] === "string" ? settings["graphVersion"] : DEFAULT_GRAPH_VERSION}`;

function body(cmd: OutboundCommand): Record<string, unknown> {
  const envelope = {
    recipient: { id: cmd.to },
    messaging_type: cmd.humanAgentTag ? "MESSAGE_TAG" : "RESPONSE",
    ...(cmd.humanAgentTag ? { tag: "HUMAN_AGENT" } : {}),
  };
  if (cmd.kind === "image" || cmd.kind === "video" || cmd.kind === "audio" || cmd.kind === "file") {
    return {
      ...envelope,
      message: {
        attachment: {
          type: cmd.kind === "file" ? "file" : cmd.kind,
          payload: { url: cmd.media?.url, is_reusable: false },
        },
      },
    };
  }
  const quick = (cmd.options ?? []).filter((o) => o.label.length <= 20).slice(0, 13);
  return {
    ...envelope,
    message: {
      text: cmd.body,
      ...(quick.length > 0
        ? {
            quick_replies: quick.map((o) => ({
              content_type: "text",
              title: o.label,
              payload: (o.value || o.label).slice(0, 1000),
            })),
          }
        : {}),
    },
  };
}

function messagingDriver(kind: "messenger" | "instagram", object: "page" | "instagram"): ChannelDriver {
  return {
    kind,
    verify(request, ctx) {
      const secret = ctx.secrets["appSecret"];
      if (!secret) return { ok: false, code: "channel_unavailable" };
      return verifySha256Header(secret, request.rawBody, request.headers["x-hub-signature-256"])
        ? { ok: true }
        : { ok: false, code: "channel_signature_invalid" };
    },
    handshake: metaHandshake,
    parse: (request) => parseMessaging(request.rawBody, object),
    async send(cmd: OutboundCommand, ctx: DriverContext): Promise<SendResult> {
      const token = ctx.secrets["accessToken"];
      const accountId = ctx.settings["accountId"];
      if (!token || typeof accountId !== "string") {
        return {
          outcome: "rejected",
          code: "channel_not_configured",
          detail: "Add the access token and the page or account id in the channel settings.",
        };
      }
      return graphPost(
        ctx.http,
        `${base(ctx.settings)}/${accountId}/messages`,
        token,
        body(cmd),
        (json) => (json as { message_id?: string } | null)?.message_id ?? null,
      );
    },
    async health(ctx) {
      const token = ctx.secrets["accessToken"];
      const accountId = ctx.settings["accountId"];
      if (!token || typeof accountId !== "string")
        return { health: "error", detail: "The access token or account id is missing." };
      try {
        const response = await ctx.http({
          method: "GET",
          url: `${base(ctx.settings)}/${accountId}?fields=name`,
          headers: { authorization: `Bearer ${token}` },
        });
        if (response.status === 200) return { health: "healthy", detail: null };
        if (response.status === 400 || response.status === 401)
          return { health: "error", detail: "The access token is not valid. Reconnect the channel." };
        return { health: "warning", detail: `The provider answered ${response.status}.` };
      } catch (error) {
        return { health: "warning", detail: error instanceof Error ? error.message : "Could not reach the provider." };
      }
    },
  };
}

export const messengerDriver = messagingDriver("messenger", "page");
export const instagramDriver = messagingDriver("instagram", "instagram");
