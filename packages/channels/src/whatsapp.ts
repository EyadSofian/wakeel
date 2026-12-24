import type { Json } from "@wakeel/contracts";
import { safeEqual, verifySha256Header } from "./crypto";
import { DEFAULT_GRAPH_HOST, DEFAULT_GRAPH_VERSION, graphPost, mapGraphFailure } from "./graph";
import {
  type ChannelDriver,
  type DriverContext,
  emptyBatch,
  type OutboundCommand,
  type ParsedAttachment,
  type ParsedBatch,
  type ParsedInbound,
  type ProviderTemplate,
  type RawRequest,
  type SendResult,
  type Settings,
} from "./types";

/**
 * WhatsApp Cloud API (ADR-114, Phase 40). Inbound: `entry[].changes[].value` with `messages`,
 * `statuses` and `contacts`. A customer who uses a WhatsApp username may arrive with a
 * business-scoped id (`user_id`) and no phone number; the identity is keyed by that id and the
 * phone is only an attribute when Meta supplies it, so such a customer is never dropped.
 */

interface WaValue {
  metadata?: { phone_number_id?: string; display_phone_number?: string };
  contacts?: { wa_id?: string; user_id?: string; profile?: { name?: string; username?: string } }[];
  messages?: WaMessage[];
  statuses?: WaStatus[];
}

interface WaMessage {
  id: string;
  from?: string;
  user_id?: string;
  timestamp: string;
  type: string;
  text?: { body?: string };
  image?: WaMedia;
  video?: WaMedia;
  audio?: WaMedia & { voice?: boolean };
  document?: WaMedia & { filename?: string };
  sticker?: WaMedia;
  location?: { latitude: number; longitude: number; name?: string; address?: string };
  contacts?: { name?: { formatted_name?: string }; phones?: { phone?: string }[] }[];
  interactive?: {
    type?: string;
    button_reply?: { id?: string; title?: string };
    list_reply?: { id?: string; title?: string; description?: string };
  };
  button?: { text?: string; payload?: string };
  reaction?: { message_id?: string; emoji?: string };
  context?: { id?: string };
  referral?: { source_url?: string; source_type?: string; headline?: string; body?: string; ctwa_clid?: string };
  errors?: { code?: number; title?: string }[];
}

interface WaMedia {
  id?: string;
  mime_type?: string;
  caption?: string;
  sha256?: string;
}

interface WaStatus {
  id: string;
  status: string;
  timestamp: string;
  recipient_id?: string;
  errors?: { code?: number; title?: string; message?: string; error_data?: { details?: string } }[];
}

const seconds = (value: string): Date => new Date(Number(value) * 1000);

function media(
  kind: "image" | "video" | "audio" | "file",
  m: WaMedia,
  extra: Partial<ParsedAttachment> = {},
): ParsedAttachment {
  return {
    mimeType: m.mime_type ?? "application/octet-stream",
    ...(m.id ? { providerMediaId: m.id } : {}),
    ...extra,
  };
}

function parseMessage(m: WaMessage, value: WaValue): ParsedInbound | null {
  const externalId = m.from ?? m.user_id;
  if (!externalId) return null;
  const contact = value.contacts?.find((c) => (m.from && c.wa_id === m.from) || (m.user_id && c.user_id === m.user_id));
  const from: ParsedInbound["from"] = {
    externalId,
    ...(m.user_id ? { bsuid: m.user_id } : {}),
    // Only a real phone number is a phone: a business-scoped id is never turned into one.
    ...(m.from && /^\d{7,15}$/.test(m.from) ? { phone: `+${m.from}` } : {}),
    ...(contact?.profile?.username ? { username: contact.profile.username } : {}),
    ...(contact?.profile?.name ? { name: contact.profile.name } : {}),
  };
  const base = {
    providerMessageId: m.id,
    sentAt: seconds(m.timestamp),
    ...(m.context?.id ? { replyToProviderId: m.context.id } : {}),
  };
  const referral: Record<string, Json> = m.referral
    ? {
        referral: {
          ...(m.referral.source_url ? { url: m.referral.source_url } : {}),
          ...(m.referral.headline ? { headline: m.referral.headline } : {}),
          ...(m.referral.source_type ? { type: m.referral.source_type } : {}),
        },
      }
    : {};
  const message = (
    kind: ParsedInbound["message"]["kind"],
    body: string | null,
    payload: Record<string, Json> = {},
    attachments: ParsedAttachment[] = [],
  ): ParsedInbound => ({
    from,
    message: { ...base, kind, body, payload: { ...payload, ...referral }, attachments },
  });
  switch (m.type) {
    case "text":
      return message("text", m.text?.body ?? "");
    case "image":
      return m.image ? message("image", m.image.caption ?? null, {}, [media("image", m.image)]) : null;
    case "video":
      return m.video ? message("video", m.video.caption ?? null, {}, [media("video", m.video)]) : null;
    case "audio":
      return m.audio ? message("audio", null, { voice: m.audio.voice === true }, [media("audio", m.audio)]) : null;
    case "document":
      return m.document
        ? message("file", m.document.caption ?? null, {}, [
            media("file", m.document, m.document.filename ? { fileName: m.document.filename } : {}),
          ])
        : null;
    case "sticker":
      return m.sticker ? message("image", null, { sticker: true }, [media("image", m.sticker)]) : null;
    case "location":
      return m.location
        ? message("location", [m.location.name, m.location.address].filter(Boolean).join("\n") || null, {
            latitude: m.location.latitude,
            longitude: m.location.longitude,
            ...(m.location.name ? { name: m.location.name } : {}),
          })
        : null;
    case "contacts":
      return message(
        "text",
        (m.contacts ?? [])
          .map((c) => [c.name?.formatted_name, ...(c.phones ?? []).map((p) => p.phone)].filter(Boolean).join(" "))
          .join("\n") || null,
        { sharedContacts: true },
      );
    case "interactive": {
      const reply = m.interactive?.button_reply ?? m.interactive?.list_reply;
      return reply ? message("interactive", reply.title ?? null, { postback: reply.id ?? reply.title ?? "" }) : null;
    }
    case "button":
      return message("interactive", m.button?.text ?? null, { postback: m.button?.payload ?? m.button?.text ?? "" });
    case "reaction":
      return message("text", m.reaction?.emoji ?? null, { reaction: true, reactionTo: m.reaction?.message_id ?? "" });
    default:
      // `unsupported`, `order`, `system`...: shown honestly, never dropped silently.
      return message("text", null, { unsupportedType: m.type });
  }
}

export function parseWhatsApp(rawBody: string): ParsedBatch {
  const batch = emptyBatch();
  let root: { entry?: { changes?: { field?: string; value?: WaValue }[] }[] };
  try {
    root = JSON.parse(rawBody);
  } catch {
    return batch;
  }
  for (const entry of root.entry ?? []) {
    for (const change of entry.changes ?? []) {
      if (change.field !== "messages" || !change.value) continue;
      for (const m of change.value.messages ?? []) {
        const parsed = parseMessage(m, change.value);
        if (parsed) batch.messages.push(parsed);
      }
      for (const s of change.value.statuses ?? []) {
        const state =
          s.status === "sent" || s.status === "delivered" || s.status === "read" || s.status === "failed"
            ? s.status
            : null;
        if (!state) continue;
        const err = s.errors?.[0];
        batch.statuses.push({
          providerMessageId: s.id,
          state,
          at: seconds(s.timestamp),
          ...(err
            ? {
                errorCode: String(err.code ?? "failed"),
                errorDetail:
                  err.error_data?.details ?? err.message ?? err.title ?? "The provider could not deliver this.",
              }
            : {}),
        });
      }
    }
  }
  return batch;
}

const graphUrl = (settings: Settings, path: string) =>
  `https://${typeof settings["graphHost"] === "string" ? settings["graphHost"] : DEFAULT_GRAPH_HOST}/${typeof settings["graphVersion"] === "string" ? settings["graphVersion"] : DEFAULT_GRAPH_VERSION}/${path}`;

function sendPayload(cmd: OutboundCommand): Record<string, unknown> {
  const base = {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to: cmd.to,
    ...(cmd.replyToProviderId ? { context: { message_id: cmd.replyToProviderId } } : {}),
  };
  switch (cmd.kind) {
    case "image":
    case "video":
    case "audio":
    case "file": {
      const type = cmd.kind === "file" ? "document" : cmd.kind;
      return {
        ...base,
        type,
        [type]: {
          link: cmd.media?.url,
          ...(cmd.body && type !== "audio" ? { caption: cmd.body } : {}),
          ...(type === "document" && cmd.media?.name ? { filename: cmd.media.name } : {}),
        },
      };
    }
    case "location":
      return {
        ...base,
        type: "location",
        location: {
          latitude: cmd.location?.latitude,
          longitude: cmd.location?.longitude,
          ...(cmd.location?.title ? { name: cmd.location.title } : {}),
          ...(cmd.body ? { address: cmd.body } : {}),
        },
      };
    case "template":
      return {
        ...base,
        type: "template",
        template: {
          name: cmd.template?.name,
          language: { code: cmd.template?.language },
          ...(cmd.template?.params.length
            ? {
                components: [
                  {
                    type: "body",
                    parameters: cmd.template.params.map((text, i) => ({
                      type: "text",
                      ...(cmd.template?.names?.[i] ? { parameter_name: cmd.template.names[i] } : {}),
                      text,
                    })),
                  },
                ],
              }
            : {}),
        },
      };
    default: {
      // Up to three options become reply buttons; more than that stays as the numbered text.
      const options = cmd.options ?? [];
      if (options.length >= 1 && options.length <= 3 && options.every((o) => o.label.length <= 20)) {
        return {
          ...base,
          type: "interactive",
          interactive: {
            type: "button",
            body: { text: cmd.body.slice(0, 1024) },
            action: {
              buttons: options.map((o, i) => ({
                type: "reply",
                reply: { id: (o.value || String(i + 1)).slice(0, 256), title: o.label },
              })),
            },
          },
        };
      }
      return { ...base, type: "text", text: { body: cmd.body, preview_url: false } };
    }
  }
}

export const whatsappDriver: ChannelDriver = {
  kind: "whatsapp",
  verify(request, ctx) {
    const secret = ctx.secrets["appSecret"];
    if (!secret) return { ok: false, code: "channel_unavailable" };
    return verifySha256Header(secret, request.rawBody, request.headers["x-hub-signature-256"])
      ? { ok: true }
      : { ok: false, code: "channel_signature_invalid" };
  },
  handshake: metaHandshake,
  parse: (request: RawRequest) => parseWhatsApp(request.rawBody),
  async send(cmd: OutboundCommand, ctx: DriverContext): Promise<SendResult> {
    const token = ctx.secrets["accessToken"];
    const phoneNumberId = ctx.settings["phoneNumberId"];
    if (!token || typeof phoneNumberId !== "string") {
      return {
        outcome: "rejected",
        code: "channel_not_configured",
        detail: "Add the access token and phone number id in the channel settings.",
      };
    }
    return graphPost(ctx.http, graphUrl(ctx.settings, `${phoneNumberId}/messages`), token, sendPayload(cmd), (json) => {
      const id = (json as { messages?: { id?: string }[] } | null)?.messages?.[0]?.id;
      return id ?? null;
    });
  },
  async fetchMedia(mediaId, ctx) {
    const token = ctx.secrets["accessToken"];
    if (!token) return { ok: false, code: "not_configured", retry: false };
    const headers = { authorization: `Bearer ${token}` };
    // The id becomes a link that lives five minutes, so both calls belong to one attempt.
    const found = await ctx.http({ method: "GET", url: graphUrl(ctx.settings, encodeURIComponent(mediaId)), headers });
    if (found.status !== 200) {
      const failure = mapGraphFailure(found);
      if (failure.outcome === "retry_later") return { ok: false, code: "unavailable", retry: true };
      const denied = found.status === 401 || failure.code === "token_expired" || failure.code === "permission_denied";
      return { ok: false, code: denied ? "not_configured" : "expired", retry: false };
    }
    let info: { url?: string; mime_type?: string } = {};
    try {
      info = JSON.parse(found.text) as typeof info;
    } catch {
      // Falls through: no link means no file.
    }
    if (!info.url || !isMediaHost(info.url, ctx.settings)) return { ok: false, code: "unavailable", retry: false };
    const file = await ctx.download({ url: info.url, headers });
    if (file.status !== 200)
      return { ok: false, code: "unavailable", retry: file.status >= 500 || file.status === 404 };
    return { ok: true, bytes: file.bytes, mimeType: info.mime_type ?? file.mimeType };
  },
  async listTemplates(ctx) {
    const token = ctx.secrets["accessToken"];
    const account = ctx.settings["businessAccountId"];
    if (!token || typeof account !== "string" || !/^\d+$/.test(account)) {
      return {
        ok: false,
        code: "not_configured",
        detail: "Add the WhatsApp Business Account ID and the access token.",
      };
    }
    const templates: ProviderTemplate[] = [];
    let after = "";
    for (let page = 0; page < TEMPLATE_PAGES; page++) {
      const response = await ctx.http({
        method: "GET",
        url: `${graphUrl(ctx.settings, `${account}/message_templates`)}?fields=id,name,language,category,status,parameter_format,components&limit=100${after ? `&after=${encodeURIComponent(after)}` : ""}`,
        headers: { authorization: `Bearer ${token}` },
      });
      if (response.status !== 200) {
        const failure = mapGraphFailure(response);
        return {
          ok: false,
          code: failure.outcome === "retry_later" ? "unavailable" : "refused",
          detail: failure.code === "invalid_parameter" ? "WhatsApp does not know this account id." : failure.detail,
        };
      }
      const json = JSON.parse(response.text) as {
        data?: Record<string, unknown>[];
        paging?: { next?: string; cursors?: { after?: string } };
      };
      for (const raw of json.data ?? []) {
        const template = toProviderTemplate(raw);
        if (template) templates.push(template);
      }
      // The cursor, not Meta's ready-made `next` link: that link carries the token.
      after = json.paging?.next ? (json.paging.cursors?.after ?? "") : "";
      if (!after) break;
    }
    return { ok: true, templates };
  },
  async health(ctx) {
    const token = ctx.secrets["accessToken"];
    const phoneNumberId = ctx.settings["phoneNumberId"];
    if (!token || typeof phoneNumberId !== "string")
      return { health: "error", detail: "The access token or phone number id is missing." };
    try {
      const response = await ctx.http({
        method: "GET",
        url: `${graphUrl(ctx.settings, phoneNumberId)}?fields=display_phone_number,quality_rating,verified_name,code_verification_status`,
        headers: { authorization: `Bearer ${token}` },
      });
      if (response.status === 401 || response.status === 400)
        return { health: "error", detail: "The access token is not valid. Reconnect the channel." };
      if (response.status !== 200) return { health: "warning", detail: `The provider answered ${response.status}.` };
      const info = JSON.parse(response.text) as { quality_rating?: string; display_phone_number?: string };
      if (info.quality_rating === "RED")
        return { health: "warning", detail: "WhatsApp rates this number's quality as low. Sending may be limited." };
      return { health: "healthy", detail: info.display_phone_number ?? null };
    } catch (error) {
      return { health: "warning", detail: error instanceof Error ? error.message : "Could not reach the provider." };
    }
  },
};

/** The hosts Meta serves customer media from. The channel's token is sent nowhere else. */
const MEDIA_HOST = /(^|\.)(fbsbx\.com|facebook\.com|fbcdn\.net|whatsapp\.net)$/;

function isMediaHost(url: string, settings: Settings): boolean {
  try {
    const { hostname, protocol } = new URL(url);
    return protocol === "https:" && (MEDIA_HOST.test(hostname) || hostname === settings["graphHost"]);
  } catch {
    return false;
  }
}

/** At most this many pages of 100 templates; Meta allows an account 6000, a sane team has dozens. */
const TEMPLATE_PAGES = 20;

function toProviderTemplate(raw: Record<string, unknown>): ProviderTemplate | null {
  const text = (key: string) => (typeof raw[key] === "string" ? (raw[key] as string) : "");
  if (!text("id") || !text("name") || !text("language")) return null;
  return {
    id: text("id"),
    name: text("name"),
    language: text("language"),
    category: text("category").toLowerCase(),
    status: text("status").toLowerCase(),
    named: text("parameter_format").toUpperCase() === "NAMED",
    components: Array.isArray(raw["components"]) ? (raw["components"] as Record<string, unknown>[]) : [],
  };
}

/** Meta's GET handshake: answer with the challenge when the verify token matches. */
export function metaHandshake(request: RawRequest, ctx: { secrets: Readonly<Record<string, string>> }): string | null {
  const q = request.query;
  const expected = ctx.secrets["verifyToken"];
  if (q["hub.mode"] !== "subscribe" || !expected || !q["hub.verify_token"] || !q["hub.challenge"]) return null;
  return safeEqual(q["hub.verify_token"], expected) ? q["hub.challenge"] : null;
}
