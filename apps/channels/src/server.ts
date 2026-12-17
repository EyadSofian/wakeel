import { randomBytes } from "node:crypto";
import {
  driverFor,
  originAllowed,
  signVisitorToken,
  verifyVisitorToken,
  WebChatMessage,
  webChatDriver,
} from "@wakeel/channels";
import { BRAND } from "@wakeel/config/brand";
import { AppError, type ChannelKind, ERRORS, type InboxEvent, type Problem } from "@wakeel/contracts";
import type { Database, Keyring } from "@wakeel/db";
import { applyBatch } from "@wakeel/inbox/pipeline";
import { getChannelRow, openChannelSecrets, readWebChat, storeReceipt } from "@wakeel/inbox/store";
import Fastify from "fastify";
import { widgetScript } from "./widget";

/**
 * The public channel intake (ADR-114 §2). Two surfaces: provider webhooks, which are verified on
 * their raw body, stored, and only then answered; and the website chat widget. Nothing here sends a
 * message or runs an agent: it stores and enqueues, so a slow worker never makes a provider retry.
 */

export interface ChannelsDeps {
  db: Database;
  keyring: Keyring;
  enqueueReceipt(workspaceId: string, receiptId: string): Promise<void>;
  enqueueTurn(conversationId: string): Promise<void>;
  publish(workspaceId: string, event: InboxEvent): Promise<void>;
  now?: () => Date;
  /** Requests per channel per minute before the intake answers 429. */
  ratePerMinute?: number;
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
    const appError =
      error instanceof AppError
        ? error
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

  app.get("/chat/v1/:file", async (request, reply) => {
    const file = (request.params as { file: string }).file;
    if (!file.endsWith(".js")) throw new AppError("not_found");
    const channel = await openChannel(file.slice(0, -3), "web_chat");
    const s = channel.settings as Record<string, unknown>;
    const color = typeof s["color"] === "string" && /^#[0-9a-fA-F]{6}$/.test(s["color"]) ? s["color"] : "#0e7c7b";
    return reply
      .type("application/javascript; charset=utf-8")
      .header("cache-control", "public, max-age=300")
      .send(
        widgetScript(channel.row.id, {
          title: typeof s["title"] === "string" ? s["title"].slice(0, 60) : "Chat",
          greeting: typeof s["greeting"] === "string" ? s["greeting"].slice(0, 300) : "",
          color,
          lang: s["language"] === "en" ? "en" : "ar",
        }),
      );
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
    if (origin !== undefined && !originAllowed(origin, channel.settings["origins"]))
      throw new AppError("channel_signature_invalid");
    cors(origin, channel.settings["origins"], reply);
    return { channel, channelId, origin };
  }

  app.post("/chat/v1/:channelId/session", async (request, reply) => {
    const { channel, channelId } = await visitor(request, reply);
    if (limited(`session:${request.ip}`)) return reply.code(429).send();
    const signingKey = channel.secrets["signingKey"];
    if (!signingKey) throw new AppError("channel_unavailable");
    const visitorId = `v_${randomBytes(12).toString("base64url")}`;
    return { token: signVisitorToken(signingKey, channelId, visitorId, Math.floor(now().getTime() / 1000)), visitorId };
  });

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
    return { ...v, visitorId: checked.visitorId };
  };

  app.post("/chat/v1/:channelId/messages", async (request, reply) => {
    const v = await authed(request, reply);
    if (limited(`chat:${v.visitorId}`)) return reply.code(429).send();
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
    const read = await deps.db.withWorkspace(v.channel.workspaceId, (tx) =>
      readWebChat(tx, {
        channelId: v.channelId,
        visitorId: v.visitorId,
        afterSeq: Number.isFinite(after) && after >= 0 ? after : 0,
      }),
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
