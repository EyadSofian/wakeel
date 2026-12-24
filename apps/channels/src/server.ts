import { randomBytes } from "node:crypto";
import {
  ChatwootDesk,
  DeskError,
  type DeskIds,
  DeskSettings,
  driverFor,
  type HttpPort,
  originAllowed,
  signVisitorToken,
  verifySiteIdentity,
  verifyVisitorToken,
  WebChatMessage,
  type WidgetMessage,
  webChatDriver,
} from "@wakeel/channels";
import { BRAND } from "@wakeel/config/brand";
import {
  AppError,
  AVATAR_EXT,
  AvatarImage,
  type ChannelKind,
  ERRORS,
  type InboxEvent,
  type Problem,
} from "@wakeel/contracts";
import type { Database, Keyring } from "@wakeel/db";
import { applyBatch } from "@wakeel/inbox/pipeline";
import { getChannelRow, openChannelSecrets, readWebChat, type SignFile, storeReceipt } from "@wakeel/inbox/store";
import Fastify from "fastify";
import { widgetPreviewPage, widgetScript, widgetSettings } from "./widget";

const escapeHtml = (text: string) =>
  text.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] ?? c);

/**
 * The public channel intake (ADR-114 §2). Two surfaces: provider webhooks, which are verified on
 * their raw body, stored, and only then answered; and the website chat widget. Nothing here sends a
 * message or runs an agent: it stores and enqueues, so a slow worker never makes a provider retry.
 */

export interface ChannelsDeps {
  db: Database;
  /** ADR-124 §3: the only origin that may frame the widget preview page. */
  studioOrigin?: string;
  keyring: Keyring;
  enqueueReceipt(workspaceId: string, receiptId: string): Promise<void>;
  enqueueTurn(conversationId: string): Promise<void>;
  publish(workspaceId: string, event: InboxEvent): Promise<void>;
  now?: () => Date;
  /** Requests per channel per minute before the intake answers 429. */
  ratePerMinute?: number;
  /** ADR-123: how a desk channel reaches its Chatwoot (egress in production). */
  deskHttp?: (workspaceId: string) => HttpPort;
  /** Signs a file's address for a visitor (ADR-133 §2). Without it a file is shown by its name. */
  signFile?: SignFile;
  /** Logs a refused identity or a desk failure: a code, never the token or a secret. */
  log?: (code: string, data: Record<string, unknown>) => void;
}

const PROBLEM = "application/problem+json";

export function buildChannelsApp(deps: ChannelsDeps) {
  const app = Fastify({ bodyLimit: 1_048_576, trustProxy: true, logger: false });
  const now = () => (deps.now ?? (() => new Date()))();
  // Raw bodies: a signature is over the exact bytes, so nothing parses before it is checked.
  app.removeAllContentTypeParsers();
  app.addContentTypeParser("*", { parseAs: "string" }, (_req, body, done) => done(null, body));

  const buckets = new Map<string, { n: number; reset: number }>();
  const limited = (key: string): boolean => {
    const t = now().getTime();
    const b = buckets.get(key);
    if (!b || b.reset < t) {
      buckets.set(key, { n: 1, reset: t + 60_000 });
      return false;
    }
    b.n += 1;
    return b.n > (deps.ratePerMinute ?? 600);
  };

  app.setErrorHandler(async (error, request, reply) => {
    if (error instanceof DeskError) deps.log?.("desk_failed", { operation: error.operation, status: error.status });
    const appError =
      error instanceof AppError
        ? error
        : error instanceof DeskError
          ? new AppError("channel_desk_failed")
          : (error as { statusCode?: number }).statusCode === 413
            ? new AppError("payload_too_large", { limit: "1 MB" })
            : new AppError("internal_error");
    const problem: Problem = {
      type: `${BRAND.errorTypeBase}:${appError.code}`,
      title: appError.title,
      status: ERRORS[appError.code].status,
      code: appError.code,
      fix: appError.fix,
      requestId: request.id,
      ...(appError.errors ? { errors: appError.errors } : {}),
    };
    return reply.code(problem.status).type(PROBLEM).send(problem);
  });

  app.get("/health/live", async () => ({ status: "ok" }));
  app.get("/health/ready", async () => {
    await deps.db.verify();
    return { status: "ready" };
  });

  const flatten = (headers: Record<string, string | string[] | undefined>) =>
    Object.fromEntries(Object.entries(headers).map(([k, v]) => [k, Array.isArray(v) ? v.join(",") : v]));
  const queryOf = (q: unknown) =>
    Object.fromEntries(
      Object.entries((q ?? {}) as Record<string, unknown>).map(([k, v]) => [k, typeof v === "string" ? v : undefined]),
    );

  async function openChannel(channelId: string, kind?: string) {
    const found = await deps.db.lookup.inboxChannel(channelId);
    if (!found) throw new AppError("channel_unavailable");
    const { row, secrets } = await deps.db.withWorkspace(found.workspaceId, async (tx) => {
      const r = await getChannelRow(tx, channelId);
      return { row: r, secrets: await openChannelSecrets(tx, deps.keyring, r) };
    });
    if (row.status !== "active" || (kind !== undefined && row.kind !== kind)) throw new AppError("channel_unavailable");
    return { workspaceId: found.workspaceId, row, secrets, settings: row.settings as Record<string, never> };
  }

  // Provider webhooks ---------------------------------------------------------------------------

  app.route({
    method: ["GET", "POST"],
    url: "/hooks/:kind/v1/:channelId",
    handler: async (request, reply) => {
      const { kind, channelId } = request.params as { kind: string; channelId: string };
      if (limited(`hook:${channelId}`)) return reply.code(429).header("retry-after", "30").send();
      const driver = driverFor(kind as ChannelKind);
      if (!driver || kind === "web_chat" || kind === "simulator") throw new AppError("channel_unavailable");
      const channel = await openChannel(channelId, kind);
      const raw = {
        method: request.method,
        rawBody: typeof request.body === "string" ? request.body : "",
        headers: flatten(request.headers),
        query: queryOf(request.query),
      };
      if (request.method === "GET") {
        const challenge = driver.handshake?.(raw, { secrets: channel.secrets, settings: channel.settings }) ?? null;
        if (challenge === null) throw new AppError("channel_signature_invalid");
        return reply.type("text/plain").send(challenge);
      }
      const verified = driver.verify(raw, { secrets: channel.secrets, settings: channel.settings });
      if (!verified.ok) throw new AppError(verified.code);
      // Store first, answer second (ADR-114 §2): an acknowledged body is never lost.
      const receiptId = await deps.db.withWorkspace(channel.workspaceId, (tx) =>
        storeReceipt(tx, channelId, raw.rawBody),
      );
      if (receiptId) await deps.enqueueReceipt(channel.workspaceId, receiptId).catch(() => undefined);
      return reply.code(200).send({});
    },
  });

  // Website chat --------------------------------------------------------------------------------

  const cors = (origin: string | undefined, allowed: unknown, reply: { header(k: string, v: string): unknown }) => {
    if (origin && originAllowed(origin, allowed)) {
      reply.header("access-control-allow-origin", origin);
      reply.header("vary", "origin");
      reply.header("access-control-allow-headers", "authorization, content-type");
      reply.header("access-control-allow-methods", "GET, POST, OPTIONS");
    }
  };

  const preview = widgetPreviewPage();
  app.get("/chat/v1/:file", async (request, reply) => {
    const file = (request.params as { file: string }).file;
    if (file === "preview.html") {
      // No data, no requests: the only script is this page's own, and only the Studio may frame it.
      return reply
        .type("text/html; charset=utf-8")
        .header("cache-control", "public, max-age=300")
        .header(
          "content-security-policy",
          `default-src 'none'; script-src 'sha256-${preview.scriptHash}'; style-src 'unsafe-inline'; img-src https: data:; frame-ancestors ${deps.studioOrigin ?? "'none'"}`,
        )
        .header("x-content-type-options", "nosniff")
        .send(preview.html);
    }
    if (!file.endsWith(".js")) throw new AppError("not_found");
    const channel = await openChannel(file.slice(0, -3), "web_chat");
    return reply
      .type("application/javascript; charset=utf-8")
      .header("cache-control", "public, max-age=300")
      .send(widgetScript(channel.row.id, widgetSettings(channel.settings as Record<string, unknown>)));
  });

  // ADR-125: a page of its own for the chat, to share as a link; the chat fills it.
  app.get("/chat/v1/:channelId/page", async (request, reply) => {
    const { channelId } = request.params as { channelId: string };
    const channel = await openChannel(channelId, "web_chat");
    const s = widgetSettings(channel.settings as Record<string, unknown>);
    const dark = s.theme === "dark";
    const html = `<!doctype html><html lang="${s.lang}" dir="${s.lang === "ar" ? "rtl" : "ltr"}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(s.title)}</title><style>html,body{margin:0;height:100%;background:${dark ? "#101214" : "#f4f5f6"}}#wakeelk-chat{height:100%;max-width:760px;margin:0 auto;padding:16px;box-sizing:border-box}@media (max-width:600px){#wakeelk-chat{padding:0}}</style></head><body><div id="wakeelk-chat"></div><script src="/chat/v1/${channel.row.id}.js" data-target="wakeelk-chat"></script></body></html>`;
    return reply
      .type("text/html; charset=utf-8")
      .header("cache-control", "public, max-age=300")
      .header(
        "content-security-policy",
        "default-src 'none'; script-src 'self'; connect-src 'self'; style-src 'unsafe-inline'; img-src https: data:",
      )
      .header("x-content-type-options", "nosniff")
      .send(html);
  });

  // ADR-125: the picture uploaded in the Studio, by its hash, so a new one is a new address.
  app.get("/chat/v1/:channelId/avatar/:file", async (request, reply) => {
    const { channelId, file } = request.params as { channelId: string; file: string };
    const channel = await openChannel(channelId, "web_chat");
    const image = AvatarImage.safeParse(channel.settings["avatarImage"]);
    if (!image.success || file !== `${image.data.hash}.${AVATAR_EXT[image.data.mime]}`) throw new AppError("not_found");
    return reply
      .type(image.data.mime)
      .header("cache-control", "public, max-age=31536000, immutable")
      .header("content-security-policy", "default-src 'none'")
      .header("x-content-type-options", "nosniff")
      .send(Buffer.from(image.data.data, "base64"));
  });

  app.options("/chat/v1/:channelId/*", async (request, reply) => {
    const { channelId } = request.params as { channelId: string };
    const channel = await openChannel(channelId, "web_chat").catch(() => undefined);
    if (channel) cors(request.headers.origin, channel.settings["origins"], reply);
    return reply.code(204).send();
  });

  /** Opens the channel and checks the origin and the visitor's token (not for `/session`). */
  async function visitor(
    request: { params: unknown; headers: Record<string, string | string[] | undefined> },
    reply: { header(k: string, v: string): unknown },
  ) {
    const { channelId } = request.params as { channelId: string };
    const channel = await openChannel(channelId, "web_chat");
    const origin = typeof request.headers["origin"] === "string" ? request.headers["origin"] : undefined;
    // The shared chat page (ADR-125) is served by this service, so its calls are same-origin: the
    // browser says so in sec-fetch-site, which a page's script cannot set.
    const sameOrigin = request.headers["sec-fetch-site"] === "same-origin";
    // ADR-129: only the websites on the channel's list, and none while the list is empty.
    if (origin !== undefined && !sameOrigin && !originAllowed(origin, channel.settings["origins"]))
      throw new AppError("web_chat_origin_not_allowed");
    cors(origin, channel.settings["origins"], reply);
    return { channel, channelId, origin };
  }

  app.post("/chat/v1/:channelId/session", async (request, reply) => {
    const { channel, channelId } = await visitor(request, reply);
    if (limited(`session:${request.ip}`)) return reply.code(429).send();
    const signingKey = channel.secrets["signingKey"];
    if (!signingKey) throw new AppError("channel_unavailable");
    const seconds = Math.floor(now().getTime() / 1000);
    // A visitor who already has a token keeps their id, so signing in on the site continues the chat.
    const header = request.headers["authorization"];
    const prior = verifyVisitorToken(
      signingKey,
      channelId,
      typeof header === "string" ? header.replace(/^Bearer\s+/i, "") : undefined,
      seconds,
    );
    const visitorId = prior.ok ? prior.visitorId : `v_${randomBytes(12).toString("base64url")}`;
    const desk = deskOf(channel);
    if (!desk) return { token: signVisitorToken(signingKey, channelId, visitorId, seconds), visitorId };
    // ADR-123 §3: a site identity is trusted only when its signature verifies; otherwise the visitor
    // stays anonymous, and keeps whatever their own token already held.
    const body = (safeJson(typeof request.body === "string" ? request.body : "") ?? {}) as { identity?: unknown };
    let ids: DeskIds | undefined = prior.ok ? prior.desk : undefined;
    if (typeof body.identity === "string" && body.identity) {
      const checked = verifySiteIdentity(channel.secrets["identitySecret"] ?? "", body.identity, seconds);
      if (checked.ok) {
        const id = checked.identity;
        const contact = await desk.client.contactFor({
          identifier: `site:${id.sub}`,
          ...(id.name ? { name: id.name } : {}),
          ...(id.email ? { email: id.email } : {}),
          ...(id.phone ? { phone: id.phone } : {}),
          ...(id.attributes ? { attributes: id.attributes } : {}),
        });
        const conversation = await desk.client.conversationFor(contact);
        ids = { contact, conversation, verified: true };
      } else {
        deps.log?.(checked.code, { channelId });
      }
    }
    return {
      token: signVisitorToken(signingKey, channelId, visitorId, seconds, ids),
      visitorId,
      identified: ids?.verified === true,
    };
  });

  /** ADR-123 §1: the channel's Chatwoot desk, or undefined for an Inbox-backed web chat. */
  const deskOf = (channel: {
    workspaceId: string;
    settings: Record<string, unknown>;
    secrets: Record<string, string>;
  }) => {
    const parsed = DeskSettings.safeParse(channel.settings["desk"]);
    if (!parsed.success) return undefined;
    const token = channel.secrets["chatwootToken"];
    if (!token || !deps.deskHttp) throw new AppError("channel_unavailable");
    return { settings: parsed.data, client: new ChatwootDesk(parsed.data, token, deps.deskHttp(channel.workspaceId)) };
  };

  // Many open widgets read the same conversation: one Chatwoot read a second, per conversation.
  const deskCache = new Map<number, { at: number; messages: WidgetMessage[] }>();
  const readDesk = async (client: ChatwootDesk, conversation: number): Promise<WidgetMessage[]> => {
    const t = now().getTime();
    const hit = deskCache.get(conversation);
    if (hit && t - hit.at < 1_000) return hit.messages;
    const messages = await client.messages(conversation);
    deskCache.set(conversation, { at: t, messages });
    if (deskCache.size > 5_000) deskCache.delete(deskCache.keys().next().value as number);
    return messages;
  };

  const authed = async (
    request: { params: unknown; headers: Record<string, string | string[] | undefined> },
    reply: { header(k: string, v: string): unknown },
  ) => {
    const v = await visitor(request, reply);
    const signingKey = v.channel.secrets["signingKey"] ?? "";
    const header = request.headers["authorization"];
    const token = typeof header === "string" ? header.replace(/^Bearer\s+/i, "") : undefined;
    const checked = verifyVisitorToken(signingKey, v.channelId, token, Math.floor(now().getTime() / 1000));
    if (!checked.ok) throw new AppError("channel_signature_invalid");
    return { ...v, visitorId: checked.visitorId, desk: checked.desk };
  };

  app.post("/chat/v1/:channelId/messages", async (request, reply) => {
    const v = await authed(request, reply);
    if (limited(`chat:${v.visitorId}`)) return reply.code(429).send();
    const desk = deskOf(v.channel);
    if (desk) {
      const parsed = WebChatMessage.safeParse(safeJson(typeof request.body === "string" ? request.body : ""));
      if (!parsed.success) {
        throw new AppError(
          "validation_failed",
          {},
          { errors: [{ path: "text", code: "invalid", message: "Write a message of 1 to 4000 characters." }] },
        );
      }
      let ids = v.desk;
      if (!ids) {
        const contact = await desk.client.contactFor({
          identifier: `visitor:${v.visitorId}`,
          ...(parsed.data.name ? { name: parsed.data.name } : {}),
          ...(parsed.data.email ? { email: parsed.data.email } : {}),
          ...(parsed.data.phone ? { phone: parsed.data.phone } : {}),
        });
        ids = { contact };
      }
      if (!ids.conversation) ids = { ...ids, conversation: await desk.client.conversationFor(ids.contact) };
      await desk.client.postVisitorMessage(ids.conversation as number, parsed.data.text, parsed.data.page);
      deskCache.delete(ids.conversation as number);
      const signingKey = v.channel.secrets["signingKey"] ?? "";
      return reply.code(202).send({
        ok: true,
        token: signVisitorToken(signingKey, v.channelId, v.visitorId, Math.floor(now().getTime() / 1000), ids),
      });
    }
    const raw = {
      method: "POST",
      rawBody: typeof request.body === "string" ? request.body : "",
      headers: { "x-visitor-id": v.visitorId },
      query: { channelId: v.channelId },
    };
    if (!WebChatMessage.safeParse(safeJson(raw.rawBody)).success) {
      throw new AppError(
        "validation_failed",
        {},
        { errors: [{ path: "text", code: "invalid", message: "Write a message of 1 to 4000 characters." }] },
      );
    }
    const batch = webChatDriver.parse(raw, { secrets: v.channel.secrets, settings: v.channel.settings });
    const applied = await applyBatch(deps.db, {
      workspaceId: v.channel.workspaceId,
      channelId: v.channelId,
      kind: "web_chat",
      batch,
      now: now(),
    });
    for (const id of applied.turns) await deps.enqueueTurn(id);
    for (const e of applied.events) await deps.publish(v.channel.workspaceId, e).catch(() => undefined);
    if (applied.failed > 0) throw new AppError("internal_error");
    return reply.code(202).send({ ok: true });
  });

  app.get("/chat/v1/:channelId/messages", async (request, reply) => {
    const v = await authed(request, reply);
    const after = Number((request.query as { after?: string }).after ?? 0);
    const desk = deskOf(v.channel);
    if (desk) {
      const conversation = v.desk?.conversation;
      if (!conversation) return reply.header("cache-control", "no-store").send({ messages: [] });
      if (limited(`read:${v.visitorId}`)) return reply.code(429).send();
      const messages = await readDesk(desk.client, conversation);
      const from = Number.isFinite(after) && after >= 0 ? after : 0;
      return reply.header("cache-control", "no-store").send({ messages: messages.filter((m) => m.id > from) });
    }
    const read = await deps.db.withWorkspace(v.channel.workspaceId, (tx) =>
      readWebChat(
        tx,
        {
          channelId: v.channelId,
          visitorId: v.visitorId,
          afterSeq: Number.isFinite(after) && after >= 0 ? after : 0,
        },
        deps.signFile,
      ),
    );
    return reply.header("cache-control", "no-store").send(read);
  });

  return app;
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
