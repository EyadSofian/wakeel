import { createHash, randomBytes } from "node:crypto";
import {
  AppError,
  AVATAR_EXT,
  AvatarImage,
  AvatarUpload,
  ChannelId,
  canonicalJson,
  IdentitySecretCreated,
  type Json,
  MAX_AVATAR_BYTES,
  mergeWidget,
  WebChatWidget,
  WebChatWidgetView,
  widgetKeysOf,
} from "@wakeel/contracts";
import type { Tx } from "@wakeel/db";
import {
  type ChannelRow,
  channelWebhookUrl,
  getChannelRow,
  openChannelSecrets,
  updateChannel,
} from "@wakeel/inbox/store";
import { audit } from "@wakeel/telemetry";
import { sql } from "drizzle-orm";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { pathParams } from "../params";
import { auditActor, requireMember } from "../studio";
import type { InboxRoutesDeps } from "./inbox";

/**
 * "Customise your web chat" (ADR-124 §2): the widget keys of a `web_chat` channel's settings, read
 * and saved as one document. The ETag is a hash of the stored widget keys, since the document is part
 * of the channel row and has no revision column of its own; a save re-reads the row `FOR UPDATE` and
 * compares in the same transaction. Keys the widget does not own (`origins`, `desk`) are never touched.
 */

const Chan = z.object({ channelId: ChannelId });

/** `"w-" + 16 hex of sha256(canonical JSON of the widget keys)`, quoted as an HTTP entity tag. */
export function widgetEtag(settings: Record<string, unknown>): string {
  const hash = createHash("sha256")
    .update(canonicalJson(widgetKeysOf(settings)))
    .digest("hex")
    .slice(0, 16);
  return `"w-${hash}"`;
}

function ifMatch(request: FastifyRequest): string {
  const header = request.headers["if-match"];
  const value = typeof header === "string" ? header.trim().replace(/^W\//, "") : "";
  if (!/^"w-[0-9a-f]{16}"$/.test(value)) {
    throw new AppError(
      "validation_failed",
      {},
      { errors: [{ path: "If-Match", code: "required", message: "Send the ETag you edited as If-Match" }] },
    );
  }
  return value;
}

/** What a picture's first bytes say it is: the magic numbers of PNG, JPEG and WebP. */
function looksLike(bytes: Buffer, mime: AvatarUpload["mime"]): boolean {
  if (mime === "image/png")
    return bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  if (mime === "image/jpeg") return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  return bytes.subarray(0, 4).toString("latin1") === "RIFF" && bytes.subarray(8, 12).toString("latin1") === "WEBP";
}

/** The channel, if it is a web chat; any other kind is not found here, so ids of other kinds leak nothing. */
async function webChatRow(tx: Tx, channelId: string, lock = false): Promise<ChannelRow> {
  if (lock) await tx.execute(sql`select 1 from inbox_channels where id = ${channelId} for update`);
  const row = await getChannelRow(tx, channelId);
  if (row.kind !== "web_chat") throw new AppError("not_found");
  return row;
}

function viewOf(row: ChannelRow, secrets: Record<string, string>, publicBase: string): WebChatWidgetView {
  const settings = (row.settings ?? {}) as Record<string, unknown>;
  const origins = Array.isArray(settings["origins"])
    ? settings["origins"].filter((o): o is string => typeof o === "string")
    : [];
  return WebChatWidgetView.parse({
    channelId: row.id,
    botId: row.botId,
    settings: widgetKeysOf(settings),
    scriptUrl: channelWebhookUrl("web_chat", row.id, publicBase),
    pageUrl: (channelWebhookUrl("web_chat", row.id, publicBase) ?? "").replace(/\.js$/, "/page"),
    origins,
    hasIdentitySecret: Boolean(secrets["identitySecret"]),
    etag: widgetEtag(settings),
  });
}

/** Registered by `inboxRoutes`, with its dependencies. */
export async function webChatRoutes(app: FastifyInstance, deps: InboxRoutesDeps): Promise<void> {
  const root = "/v1/workspaces/:workspaceId/channels/:channelId/widget";
  const { db, keyring, publicBase } = deps;

  app.get(root, async (request, reply) => {
    const m = await requireMember(deps.studio, request, reply, "inbox.manage_channels");
    const { channelId } = pathParams(Chan, request);
    const view = await db.withWorkspace(m.workspaceId, async (tx) => {
      const row = await webChatRow(tx, channelId);
      return viewOf(row, await openChannelSecrets(tx, keyring, row), publicBase);
    });
    return reply.header("etag", view.etag).send(view);
  });

  app.put(root, async (request, reply) => {
    const m = await requireMember(deps.studio, request, reply, "inbox.manage_channels");
    const { channelId } = pathParams(Chan, request);
    const expected = ifMatch(request);
    const widget = WebChatWidget.parse(request.body);
    const view = await db.withWorkspace(m.workspaceId, async (tx) => {
      const row = await webChatRow(tx, channelId, true);
      const current = (row.settings ?? {}) as Record<string, unknown>;
      if (widgetEtag(current) !== expected) {
        throw new AppError(
          "revision_conflict",
          {},
          { detail: "Someone saved this web chat after you opened it. Reload to see their changes." },
        );
      }
      const settings = mergeWidget(current, widget) as Record<string, Json>;
      await updateChannel(tx, keyring, channelId, { settings }, publicBase);
      await audit(tx, auditActor(m, request), {
        action: "channel.widget_updated",
        target: { type: "channel", id: channelId },
        meta: { popups: widget.popups?.length ?? 0 },
      });
      const saved = await webChatRow(tx, channelId);
      return viewOf(saved, await openChannelSecrets(tx, keyring, saved), publicBase);
    });
    return reply.header("etag", view.etag).send(view);
  });

  /**
   * ADR-125: a picture for the header and the launcher, sent by the Studio already cut to a small
   * square. Its bytes must be the image type it claims; it is kept beside the widget keys and served
   * by the channels service, and the answer is the address to put in `avatarUrl`.
   */
  app.post(`${root}/avatar`, async (request, reply) => {
    const m = await requireMember(deps.studio, request, reply, "inbox.manage_channels");
    const { channelId } = pathParams(Chan, request);
    const body = AvatarUpload.parse(request.body);
    const bytes = Buffer.from(body.data, "base64");
    const invalid = (message: string) =>
      new AppError("validation_failed", {}, { errors: [{ path: "data", code: "invalid_image", message }] });
    if (bytes.length === 0 || bytes.length > MAX_AVATAR_BYTES) throw invalid("Upload a picture of 256 KB or less");
    if (!looksLike(bytes, body.mime)) throw invalid("Upload a PNG, JPEG or WebP picture");
    const hash = createHash("sha256").update(bytes).digest("hex").slice(0, 16);
    const avatarImage = AvatarImage.parse({ hash, mime: body.mime, data: bytes.toString("base64") });
    const avatarUrl = `${(channelWebhookUrl("web_chat", channelId, publicBase) ?? "").replace(/\.js$/, "")}/avatar/${hash}.${AVATAR_EXT[body.mime]}`;
    await db.withWorkspace(m.workspaceId, async (tx) => {
      const row = await webChatRow(tx, channelId, true);
      const settings = { ...(row.settings ?? {}), avatarImage } as Record<string, Json>;
      await updateChannel(tx, keyring, channelId, { settings }, publicBase);
      await audit(tx, auditActor(m, request), {
        action: "channel.widget_updated",
        target: { type: "channel", id: channelId },
        meta: { avatar: true },
      });
    });
    return reply.code(201).send({ avatarUrl });
  });

  /** ADR-123 §3: a new identity secret replaces the old one at once and is shown only in this reply. */
  app.post(`${root}/identity-secret`, async (request, reply) => {
    const m = await requireMember(deps.studio, request, reply, "inbox.manage_channels");
    const { channelId } = pathParams(Chan, request);
    const identitySecret = randomBytes(32).toString("base64url");
    await db.withWorkspace(m.workspaceId, async (tx) => {
      await webChatRow(tx, channelId, true);
      await updateChannel(tx, keyring, channelId, { secrets: { identitySecret } }, publicBase);
      await audit(tx, auditActor(m, request), {
        action: "channel.identity_secret_rotated",
        target: { type: "channel", id: channelId },
      });
    });
    return reply.code(201).header("cache-control", "no-store").send(IdentitySecretCreated.parse({ identitySecret }));
  });
}
