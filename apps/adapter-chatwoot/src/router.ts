import type { BotMessagePayload, BridgeEvent, Json, SendMessageRequest } from "@wakeel/contracts";
import { z } from "zod";
import type { BridgeClient } from "./bridge";
import type { RouterPair } from "./config";
import { type HttpCall, UpstreamError } from "./http";
import { cardsAsText } from "./outbound";

/**
 * ADR-110 §1: the router pair. chatwoot-actions forwards a customer message in the Botpress-webhook
 * shape after its own gates; the adapter passes it to the Bridge, and passes the agent's replies
 * and hand-overs back to chatwoot-actions on the routes it already serves for Botpress.
 */

/**
 * The fields of chatwoot-actions' forwarded body the adapter reads. It spreads its context at the
 * top level and repeats it in `metadata`, so both are read; anything else is ignored.
 */
const ForwardedContext = z
  .object({
    chatwootConversationId: z.coerce.number().int().positive().optional().catch(undefined),
    chatwootUserId: z.union([z.string(), z.number()]).optional().catch(undefined),
    senderName: z.string().optional().catch(undefined),
    senderPhone: z.string().optional().catch(undefined),
    inboxId: z.union([z.string(), z.number()]).nullish().catch(undefined),
    isVoiceNote: z.boolean().optional().catch(undefined),
    voiceTranscribed: z.boolean().optional().catch(undefined),
  })
  .loose();

export const ForwardedMessage = ForwardedContext.extend({
  conversationId: z.string().regex(/^chatwoot-conv-\d+$/),
  userId: z.string().min(1).max(255).optional().catch(undefined),
  messageId: z.string().min(1).max(200).optional().catch(undefined),
  text: z.string().optional().catch(undefined),
  metadata: ForwardedContext.nullish().catch(undefined),
});
export type ForwardedMessage = z.infer<typeof ForwardedMessage>;

const ROUTER_CONVERSATION = /^chatwoot-conv-(\d+)$/;

/** The Bridge request for a forwarded message, or undefined when it has no text to answer. */
export function routerMessage(body: ForwardedMessage): { request: SendMessageRequest; key: string } | undefined {
  const text = (body.text ?? "").trim();
  if (!text) return undefined;
  const ctx = { ...(body.metadata ?? {}), ...stripUndefined(body) } as z.infer<typeof ForwardedContext>;
  const conversationNumber = Number(ROUTER_CONVERSATION.exec(body.conversationId)?.[1]);
  const attributes: Record<string, Json> = {
    chatwootConversationId: ctx.chatwootConversationId ?? conversationNumber,
    ...(ctx.chatwootUserId !== undefined ? { chatwootUserId: String(ctx.chatwootUserId) } : {}),
    ...(ctx.inboxId !== undefined && ctx.inboxId !== null && ctx.inboxId !== ""
      ? { inboxId: String(ctx.inboxId) }
      : {}),
    isVoiceNote: ctx.isVoiceNote ?? false,
    voiceTranscribed: ctx.voiceTranscribed ?? false,
  };
  const name = ctx.senderName?.trim();
  const phone = ctx.senderPhone?.trim();
  // chatwoot-actions names messages `msg-<chatwoot message id>`; the key matches the agent-bot
  // pair's `cw-msg-<id>`, so a message forwarded twice (a router redeploy in a burst) is absorbed.
  const messageNumber = (body.messageId ?? "").replace(/^msg-/, "");
  const key = `cw-msg-${messageNumber || `${conversationNumber}-${hash(text)}`}`.slice(0, 200);
  return {
    key,
    request: {
      ...(body.userId ? { userId: body.userId } : {}),
      user: {
        ...(name ? { name: name.slice(0, 200) } : {}),
        ...(phone ? { phone: phone.slice(0, 40) } : {}),
        attributes,
      },
      message: { type: "text", text: text.slice(0, 16_000), format: "plain" },
      externalMessageId: key,
    },
  };
}

function stripUndefined(o: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));
}

/** A short stable tag for a message without an id, so a repeat still lands on the same key. */
function hash(text: string): string {
  let h = 0;
  for (const ch of text) h = (h * 31 + (ch.codePointAt(0) ?? 0)) >>> 0;
  return h.toString(36);
}

export async function handleRouterMessage(bridge: BridgeClient, body: ForwardedMessage): Promise<void> {
  const mapped = routerMessage(body);
  if (!mapped) return;
  await bridge.sendMessage(body.conversationId, mapped.request, mapped.key);
}

/** What the customer reads for a bot message: chatwoot-actions posts plain text only. */
export function routerText(payload: BotMessagePayload): string | undefined {
  switch (payload.type) {
    case "text":
      return payload.text;
    case "choice":
    case "dropdown":
      return `${payload.text}\n\n${payload.options.map((o, i) => `${i + 1}. ${o.label}`).join("\n")}`;
    case "card":
      return cardsAsText([payload]);
    case "carousel":
      return cardsAsText(payload.items);
    case "image":
      return [payload.caption, payload.url].filter(Boolean).join("\n");
    case "file":
      return `${payload.name}\n${payload.url}`;
    case "location":
      return [payload.title, payload.address, `https://www.google.com/maps?q=${payload.latitude},${payload.longitude}`]
        .filter(Boolean)
        .join("\n");
    case "custom":
      return undefined;
  }
}

/** Arabic, because a person at Engosoft reads it as the hand-over summary (ADR-110 §1). */
export const ROUTER_ERROR_SUMMARY = "تعذر على المساعد الرد على العميل، يرجى المتابعة.";

/**
 * Platform → router. Throws when the router answers non-2xx, so the webhook answers 502 and the
 * Bridge retries in order. A 200 that says the reply was skipped (the conversation was resolved
 * meanwhile) is success: the reply is dropped, as chatwoot-actions decides today.
 */
export async function handleRouterEvent(pair: RouterPair, http: HttpCall, event: BridgeEvent): Promise<void> {
  if (!ROUTER_CONVERSATION.test(event.conversation.externalId)) return;
  const conversationId = event.conversation.externalId;
  const post = async (path: string, body: Record<string, unknown>) => {
    let status = 0;
    try {
      status = (
        await http({
          method: "POST",
          url: `${pair.routerBaseUrl}${path}`,
          headers: { "x-botpress-secret": pair.routerSecret },
          body,
          timeoutMs: 15_000,
        })
      ).status;
    } catch {
      status = 0;
    }
    if (status < 200 || status >= 300) throw new RouterError(status, path);
  };
  switch (event.type) {
    case "message.created": {
      const text = routerText(event.data.message.payload)?.trim();
      if (text) await post("/botpress/response", { conversationId, text });
      return;
    }
    case "handoff.requested":
      return post("/botpress-cloud", {
        conversationId,
        summary: event.data.summary || event.data.reason,
        resolvedReentry: true,
        source: "wakeelk",
      });
    case "error":
      if (event.data.retryable) return;
      return post("/botpress-cloud", {
        conversationId,
        summary: ROUTER_ERROR_SUMMARY,
        department: "operations",
        resolvedReentry: true,
        source: "wakeelk",
      });
    default:
      // typing: chatwoot-actions has no typing route. turn.completed and conversation.ended: nothing to post.
      return;
  }
}

/** The router refused or could not be reached. Carries the path and status, never the secret. */
export class RouterError extends UpstreamError {
  constructor(status: number, path: string) {
    super("router", status, path);
  }
}
