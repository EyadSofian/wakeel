import { randomBytes } from "node:crypto";
import { type Holder, holds } from "@wakeel/auth";
import { SSE_HEADERS, sseFrame } from "@wakeel/bridge";
import { AVAILABLE_KINDS, driverFor, type HttpPort } from "@wakeel/channels";
import { FILE_LIMITS } from "@wakeel/config";
import {
  AddNoteRequest,
  AppError,
  AssignRequest,
  type ChannelHealthCheck,
  ChannelId,
  type ChannelKind,
  ContactId,
  ContactListQuery,
  CreateChannelRequest,
  CreateContactRequest,
  CreateInboxAttachmentRequest,
  type CreateInboxAttachmentResponse,
  InboxAttachmentId,
  type InboxEvent,
  LinkContactRequest,
  OutboundMessageId,
  ResolveRequest,
  RetryRequest,
  SendReplyRequest,
  SendTemplateRequest,
  SimulatorMessageRequest,
  SnoozeRequest,
  ThreadId,
  ThreadListQuery,
  ThreadMessagesQuery,
  UpdateChannelRequest,
  UpdateContactRequest,
} from "@wakeel/contracts";
import { type Database, type Keyring, memberships, type ObjectStore, outboundMessages, type Tx } from "@wakeel/db";
import { baseMime, CAPABILITIES, readTemplate } from "@wakeel/inbox";
import { applyBatch } from "@wakeel/inbox/pipeline";
import {
  addNote,
  assertThreadVisible,
  assignThread,
  attachmentFileKey,
  claimThread,
  completeUpload,
  createChannel,
  createContact,
  createUpload,
  deleteChannel,
  getChannel,
  getChannelRow,
  getContact,
  getThreadDetail,
  getUpload,
  inboxCounts,
  linkIdentityToContact,
  listChannels,
  listChannelTemplates,
  listContacts,
  listThreads,
  markRead,
  messagesSince,
  openChannelSecrets,
  type ReplyResult,
  releaseAgentHandoff,
  resolveThread,
  resumeAi,
  retryOutbound,
  saveTemplates,
  sendReply,
  sendTemplate,
  setChannelHealth,
  setThreadPending,
  snoozeThread,
  updateChannel,
  updateContact,
} from "@wakeel/inbox/store";
import { audit } from "@wakeel/telemetry";
import { and, eq } from "drizzle-orm";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { pathParams } from "../params";
import { auditActor, type MemberContext, requireMember, type StudioDeps } from "../studio";
import { webChatRoutes } from "./web-chat";

/** What the inbox routes need beyond the Studio's: the queue, realtime, egress and the public base. */
export interface InboxRoutesDeps {
  studio: StudioDeps;
  db: Database;
  keyring: Keyring;
  objectStore: ObjectStore;
  /** The public origin providers and websites reach (`api.<host>`): channel addresses are built from it. */
  publicBase: string;
  enqueueOutbound(workspaceId: string, outboundId: string): Promise<void>;
  enqueueTurn(conversationId: string): Promise<void>;
  publish(workspaceId: string, event: InboxEvent): Promise<void>;
  /** Calls `handler` with each realtime event of the workspace until the returned function is called. */
  subscribe(workspaceId: string, handler: (event: InboxEvent) => void): Promise<() => Promise<void>>;
  http(workspaceId: string): HttpPort;
  /** Digits of the country code a number typed without one is read in. Defaults to Egypt. */
  defaultCountryCode?: string;
  now?: () => Date;
}

const Thread = z.object({ threadId: ThreadId });
const Contact = z.object({ contactId: ContactId });
const Chan = z.object({ channelId: ChannelId });
const Outbound = z.object({ outboundId: OutboundMessageId });
const Attachment = z.object({ attachmentId: InboxAttachmentId });
const ReadBody = z.strictObject({ seq: z.number().int().nonnegative() });

const cursorOf = (value: { createdAt: string; id: string }) =>
  Buffer.from(`${value.createdAt}|${value.id}`).toString("base64url");
const readCursor = (raw: string) => {
  const [createdAt, id] = Buffer.from(raw, "base64url").toString("utf8").split("|");
  const date = createdAt ? new Date(createdAt) : undefined;
  if (!date || Number.isNaN(date.getTime()) || !id) {
    throw new AppError("validation_failed", {}, { detail: "Reload the list to reset its cursor." });
  }
  return { createdAt: date, id };
};

/** Secrets the platform makes for a channel and shows its admin; the provider's own are never shown. */
const REVEALABLE = ["verifyToken", "signingKey"] as const;

/**
 * The inbox API (ADR-112 to 114): contacts, channels and the staff's view of threads. Every route
 * is a signed-in member's (never an API key's), guarded by the permissions of ADR-113 §6, and every
 * change that is not a message is audited without its content.
 */
export async function inboxRoutes(app: FastifyInstance, deps: InboxRoutesDeps): Promise<void> {
  const root = "/v1/workspaces/:workspaceId";
  const db = deps.db;
  const now = () => (deps.now ?? (() => new Date()))();
  const countryCode = deps.defaultCountryCode ?? "20";

  const member = (request: FastifyRequest, reply: FastifyReply, permission: Parameters<typeof requireMember>[3]) =>
    requireMember(deps.studio, request, reply, permission);
  const viewerOf = (m: MemberContext) => ({
    membershipId: m.membership.id,
    seeAll: holds(m.membership, "inbox.assign"),
  });
  /** Runs `work` on a thread the member may see; any other is not found, whatever the action. */
  const onThread = <T>(m: MemberContext, threadId: string, work: (tx: Tx) => Promise<T>): Promise<T> =>
    db.withWorkspace(m.workspaceId, async (tx) => {
      await assertThreadVisible(tx, threadId, viewerOf(m));
      return work(tx);
    });

  // Contacts ------------------------------------------------------------------------------------

  app.get(`${root}/contacts`, async (request, reply) => {
    const m = await member(request, reply, "contact.read");
    const q = ContactListQuery.parse(request.query);
    const rows = await db.withWorkspace(m.workspaceId, (tx) =>
      listContacts(tx, {
        limit: q.limit,
        ...(q.search ? { search: q.search } : {}),
        ...(q.cursor ? { cursor: readCursor(q.cursor) } : {}),
      }),
    );
    const data = rows.slice(0, q.limit);
    const last = data.at(-1);
    return { data, nextCursor: last && rows.length > q.limit ? cursorOf(last) : null };
  });

  app.post(`${root}/contacts`, async (request, reply) => {
    const m = await member(request, reply, "contact.write");
    const body = CreateContactRequest.parse(request.body);
    const created = await db.withWorkspace(m.workspaceId, async (tx) => {
      const c = await createContact(tx, body, { defaultCountryCode: countryCode });
      await audit(tx, auditActor(m, request), { action: "contact.created", target: { type: "contact", id: c.id } });
      return c;
    });
    return reply.code(201).send(created);
  });

  app.get(`${root}/contacts/:contactId`, async (request, reply) => {
    const m = await member(request, reply, "contact.read");
    const { contactId } = pathParams(Contact, request);
    return db.withWorkspace(m.workspaceId, (tx) => getContact(tx, contactId));
  });

  app.patch(`${root}/contacts/:contactId`, async (request, reply) => {
    const m = await member(request, reply, "contact.write");
    const { contactId } = pathParams(Contact, request);
    const body = UpdateContactRequest.parse(request.body);
    return db.withWorkspace(m.workspaceId, async (tx) => {
      const c = await updateContact(tx, contactId, body, { defaultCountryCode: countryCode });
      await audit(tx, auditActor(m, request), { action: "contact.updated", target: { type: "contact", id: c.id } });
      return c;
    });
  });

  // Channels ------------------------------------------------------------------------------------

  // ADR-124: a web chat channel's widget settings, its identity secret and its popups.
  await webChatRoutes(app, deps);

  app.get(`${root}/channels`, async (request, reply) => {
    const m = await member(request, reply, "inbox.read");
    return { data: await db.withWorkspace(m.workspaceId, (tx) => listChannels(tx, deps.publicBase)), nextCursor: null };
  });

  app.post(`${root}/channels`, async (request, reply) => {
    const m = await member(request, reply, "inbox.manage_channels");
    const body = CreateChannelRequest.parse(request.body);
    if (!driverFor(body.kind)) {
      throw new AppError(
        "validation_failed",
        {},
        {
          errors: [
            {
              path: "kind",
              code: "not_available",
              message: `${body.kind} is not available yet. Available: ${AVAILABLE_KINDS.join(", ")}.`,
            },
          ],
        },
      );
    }
    // Secrets the platform owns are made here, so a builder never invents a weak one.
    const secrets = { ...body.secrets };
    if (body.kind === "web_chat" || body.kind === "custom")
      secrets["signingKey"] ??= randomBytes(32).toString("base64url");
    if (body.kind === "whatsapp" || body.kind === "messenger" || body.kind === "instagram") {
      secrets["verifyToken"] ??= randomBytes(24).toString("base64url");
    }
    const created = await db.withWorkspace(m.workspaceId, async (tx) => {
      const channel = await createChannel(tx, deps.keyring, { ...body, secrets }, deps.publicBase);
      await audit(tx, auditActor(m, request), {
        action: "channel.created",
        target: { type: "channel", id: channel.id },
        meta: { kind: body.kind },
      });
      return channel;
    });
    return reply
      .code(201)
      .header("cache-control", "no-store")
      .send({
        channel: created,
        setup: {
          webhookUrl: created.webhookUrl,
          verifyToken: secrets["verifyToken"] ?? null,
          signingKey: secrets["signingKey"] ?? null,
        },
      });
  });

  app.patch(`${root}/channels/:channelId`, async (request, reply) => {
    const m = await member(request, reply, "inbox.manage_channels");
    const { channelId } = pathParams(Chan, request);
    const body = UpdateChannelRequest.parse(request.body);
    return db.withWorkspace(m.workspaceId, async (tx) => {
      const channel = await updateChannel(tx, deps.keyring, channelId, body, deps.publicBase);
      await audit(tx, auditActor(m, request), {
        action: "channel.updated",
        target: { type: "channel", id: channel.id },
        meta: {
          fields: Object.keys(body).filter((k) => k !== "secrets"),
          secrets: body.secrets ? Object.keys(body.secrets) : [],
        },
      });
      return channel;
    });
  });

  app.delete(`${root}/channels/:channelId`, async (request, reply) => {
    const m = await member(request, reply, "inbox.manage_channels");
    const { channelId } = pathParams(Chan, request);
    await db.withWorkspace(m.workspaceId, async (tx) => {
      await deleteChannel(tx, channelId);
      await audit(tx, auditActor(m, request), {
        action: "channel.deleted",
        target: { type: "channel", id: channelId },
      });
    });
    return reply.code(204).send();
  });

  /** The address and the platform-made secrets, for pasting into the provider. Audited on each read. */
  app.post(`${root}/channels/:channelId/setup`, async (request, reply) => {
    const m = await member(request, reply, "inbox.manage_channels");
    const { channelId } = pathParams(Chan, request);
    const result = await db.withWorkspace(m.workspaceId, async (tx) => {
      const row = await getChannelRow(tx, channelId);
      const secrets = await openChannelSecrets(tx, deps.keyring, row);
      await audit(tx, auditActor(m, request), {
        action: "channel.setup_revealed",
        target: { type: "channel", id: channelId },
      });
      return {
        webhookUrl: (await getChannel(tx, channelId, deps.publicBase)).webhookUrl,
        verifyToken: secrets[REVEALABLE[0]] ?? null,
        signingKey: secrets[REVEALABLE[1]] ?? null,
      };
    });
    return reply.header("cache-control", "no-store").send(result);
  });

  app.post(`${root}/channels/:channelId/check`, async (request, reply) => {
    const m = await member(request, reply, "inbox.manage_channels");
    const { channelId } = pathParams(Chan, request);
    const row = await db.withWorkspace(m.workspaceId, (tx) => getChannelRow(tx, channelId));
    const driver = driverFor(row.kind as ChannelKind);
    let result: ChannelHealthCheck = { health: "unknown", detail: "This channel type has no health check." };
    if (driver?.health) {
      const secrets = await db.withWorkspace(m.workspaceId, (tx) => openChannelSecrets(tx, deps.keyring, row));
      const checked = await driver.health({
        secrets,
        settings: row.settings as Record<string, never>,
        http: deps.http(m.workspaceId),
      });
      result = { health: checked.health, detail: checked.detail };
    } else if (driver) {
      result = { health: "healthy", detail: null };
    }
    await db.withWorkspace(m.workspaceId, (tx) => setChannelHealth(tx, channelId, result.health, result.detail));
    return result;
  });

  // Templates (ADR-133 §4) -----------------------------------------------------------------------

  app.get(`${root}/channels/:channelId/templates`, async (request, reply) => {
    const m = await member(request, reply, "inbox.read");
    const { channelId } = pathParams(Chan, request);
    return {
      data: await db.withWorkspace(m.workspaceId, (tx) => listChannelTemplates(tx, channelId)),
      nextCursor: null,
    };
  });

  /** Replaces the stored list with what the provider has now. */
  app.post(`${root}/channels/:channelId/templates/sync`, async (request, reply) => {
    const m = await member(request, reply, "inbox.manage_channels");
    const { channelId } = pathParams(Chan, request);
    const { row, secrets } = await db.withWorkspace(m.workspaceId, async (tx) => {
      const found = await getChannelRow(tx, channelId);
      return { row: found, secrets: await openChannelSecrets(tx, deps.keyring, found) };
    });
    const kind = row.kind as ChannelKind;
    const driver = driverFor(kind);
    if (!CAPABILITIES[kind].templates || !driver?.listTemplates) throw new AppError("template_not_sendable");
    const listed = await driver
      .listTemplates({
        secrets,
        settings: row.settings as Record<string, never>,
        http: deps.http(m.workspaceId),
      })
      .catch(() => ({ ok: false as const, code: "unavailable" as const, detail: "it could not be reached" }));
    if (!listed.ok) {
      if (listed.code === "not_configured") throw new AppError("template_account_missing");
      throw new AppError("template_sync_failed", { message: listed.detail });
    }
    return db.withWorkspace(m.workspaceId, async (tx) => {
      await saveTemplates(tx, channelId, listed.templates.map(readTemplate), now());
      await audit(tx, auditActor(m, request), {
        action: "channel.templates_synced",
        target: { type: "channel", id: channelId },
        meta: { count: listed.templates.length },
      });
      return { data: await listChannelTemplates(tx, channelId), nextCursor: null };
    });
  });

  // Threads -------------------------------------------------------------------------------------

  app.get(`${root}/inbox/threads`, async (request, reply) => {
    const m = await member(request, reply, "inbox.read");
    const q = ThreadListQuery.parse(request.query);
    return db.withWorkspace(m.workspaceId, (tx) => listThreads(tx, q, viewerOf(m), now()));
  });

  app.get(`${root}/inbox/counts`, async (request, reply) => {
    const m = await member(request, reply, "inbox.read");
    return db.withWorkspace(m.workspaceId, (tx) => inboxCounts(tx, viewerOf(m)));
  });

  app.get(`${root}/inbox/threads/:threadId`, async (request, reply) => {
    const m = await member(request, reply, "inbox.read");
    const { threadId } = pathParams(Thread, request);
    const q = ThreadMessagesQuery.parse(request.query);
    const detail = await db.withWorkspace(m.workspaceId, (tx) =>
      getThreadDetail(
        tx,
        threadId,
        viewerOf(m),
        { limit: q.limit, ...(q.beforeSeq ? { beforeSeq: q.beforeSeq } : {}) },
        now(),
      ),
    );
    return {
      thread: detail.summary,
      contact: detail.contact,
      cycles: detail.cycles,
      messages: detail.messages,
      notes: detail.notes,
      // The agent's side is not named to someone who may not open it (ADR-136).
      agent: holds(m.membership, "conversation.read") ? detail.agent : null,
      ticket: detail.ticket,
      nextBeforeSeq: detail.nextBeforeSeq,
      lastSeq: detail.lastSeq,
    };
  });

  /** A short-lived link to one stored attachment; the page asks only when someone opens it. */
  app.get(`${root}/inbox/attachments/:attachmentId/url`, async (request, reply) => {
    const m = await member(request, reply, "inbox.read");
    const { attachmentId } = pathParams(Attachment, request);
    const file = await db.withWorkspace(m.workspaceId, async (tx) => {
      const found = await attachmentFileKey(tx, attachmentId);
      if (found) await assertThreadVisible(tx, found.threadId, viewerOf(m));
      return found;
    });
    if (!file) throw new AppError("not_found");
    const url = await deps.objectStore.presignGet(file.key, {
      ttlSeconds: FILE_LIMITS.downloadUrlSeconds,
      // Always named, so the store answers "download this": a file never runs as a page of its host.
      downloadName: file.name,
    });
    return reply.header("cache-control", "no-store").send({ url });
  });

  const event = (workspaceId: string, e: InboxEvent) => deps.publish(workspaceId, e).catch(() => undefined);

  /** Announces a file for a reply and signs one PUT for exactly it; the browser uploads the bytes. */
  app.post(`${root}/inbox/threads/:threadId/attachments`, async (request, reply) => {
    const m = await member(request, reply, "inbox.reply");
    const { threadId } = pathParams(Thread, request);
    const body = CreateInboxAttachmentRequest.parse(request.body);
    const { attachment, file } = await onThread(m, threadId, (tx) =>
      createUpload(tx, {
        workspaceId: m.workspaceId,
        threadId,
        membershipId: m.membership.id,
        userId: m.session.user.id,
        request: body,
        now: now(),
      }),
    );
    const ttlSeconds = FILE_LIMITS.uploadUrlSeconds;
    const res: CreateInboxAttachmentResponse = {
      attachment,
      upload: {
        url: await deps.objectStore.presignPut(file.key, { mime: file.mime, size: file.size, ttlSeconds }),
        method: "PUT",
        headers: { "content-type": file.mime },
        expiresAt: new Date(now().getTime() + ttlSeconds * 1000).toISOString(),
      },
    };
    return reply.code(201).header("cache-control", "no-store").send(res);
  });

  app.post(`${root}/inbox/attachments/:attachmentId/complete`, async (request, reply) => {
    const m = await member(request, reply, "inbox.reply");
    const { attachmentId } = pathParams(Attachment, request);
    const { file } = await db.withWorkspace(m.workspaceId, (tx) => getUpload(tx, attachmentId, m.membership.id));
    const head = await deps.objectStore.head(file.key);
    if (!head || head.size !== file.size || (head.mime !== undefined && baseMime(head.mime) !== file.mime)) {
      throw new AppError("upload_incomplete");
    }
    return db.withWorkspace(m.workspaceId, async (tx) =>
      completeUpload(tx, (await getUpload(tx, attachmentId, m.membership.id)).row),
    );
  });

  /** Queues every message of an accepted reply, once, and tells open screens. */
  const accepted = async (m: MemberContext, threadId: string, sent: ReplyResult, reply: FastifyReply) => {
    if (!sent.replayed) {
      for (const id of sent.outboundIds) await deps.enqueueOutbound(m.workspaceId, id);
      await event(m.workspaceId, {
        type: "message.created",
        threadId: threadId as InboxEvent["threadId"],
        seq: sent.seq,
      });
    }
    return reply.code(sent.replayed ? 200 : 202).send(sent);
  };

  app.post(`${root}/inbox/threads/:threadId/template`, async (request, reply) => {
    const m = await member(request, reply, "inbox.reply");
    const { threadId } = pathParams(Thread, request);
    const body = SendTemplateRequest.parse(request.body);
    const sent = await onThread(m, threadId, (tx) =>
      sendTemplate(tx, { threadId, membershipId: m.membership.id, request: body, now: now() }),
    );
    return accepted(m, threadId, sent, reply);
  });

  app.post(`${root}/inbox/threads/:threadId/messages`, async (request, reply) => {
    const m = await member(request, reply, "inbox.reply");
    const { threadId } = pathParams(Thread, request);
    const body = SendReplyRequest.parse(request.body);
    const sent = await onThread(m, threadId, (tx) =>
      sendReply(tx, { threadId, membershipId: m.membership.id, request: body, now: now() }),
    );
    return accepted(m, threadId, sent, reply);
  });

  app.post(`${root}/inbox/threads/:threadId/notes`, async (request, reply) => {
    const m = await member(request, reply, "inbox.reply");
    const { threadId } = pathParams(Thread, request);
    const body = AddNoteRequest.parse(request.body);
    const note = await onThread(m, threadId, (tx) =>
      addNote(tx, { threadId, membershipId: m.membership.id, body: body.body, mentions: body.mentions }),
    );
    await event(m.workspaceId, { type: "note.created", threadId });
    return reply.code(201).send(note);
  });

  const act = async (
    request: FastifyRequest,
    reply: FastifyReply,
    run: (m: MemberContext, threadId: string) => Promise<unknown>,
    permission: "inbox.reply" | "inbox.assign" = "inbox.reply",
  ) => {
    const m = await member(request, reply, permission);
    const { threadId } = pathParams(Thread, request);
    const result = await run(m, threadId);
    await event(m.workspaceId, { type: "thread.updated", threadId });
    return result ?? { ok: true };
  };

  app.post(`${root}/inbox/threads/:threadId/claim`, (request, reply) =>
    act(request, reply, (m, threadId) =>
      onThread(m, threadId, (tx) => claimThread(tx, { threadId, membershipId: m.membership.id })),
    ),
  );

  app.post(`${root}/inbox/threads/:threadId/assign`, (request, reply) =>
    act(
      request,
      reply,
      (m, threadId) => {
        const body = AssignRequest.parse(request.body);
        return onThread(m, threadId, async (tx) => {
          if (body.membershipId) {
            // Someone who cannot reply, or may not open Desk (ADR-136), would hold the conversation
            // where nobody else looks for it.
            const [to] = await tx
              .select({ role: memberships.role, access: memberships.access })
              .from(memberships)
              .where(and(eq(memberships.id, body.membershipId), eq(memberships.workspaceId, m.workspaceId)));
            if (!to || !holds(to as Holder, "inbox.reply")) {
              throw new AppError(
                "validation_failed",
                {},
                { errors: [{ path: "membershipId", code: "cannot_reply", message: "Choose someone who can reply" }] },
              );
            }
          }
          const state = await assignThread(tx, {
            threadId,
            toMembershipId: body.membershipId,
            actorMembershipId: m.membership.id,
          });
          await audit(tx, auditActor(m, request), {
            action: "thread.assigned",
            target: { type: "thread", id: threadId },
          });
          return state;
        });
      },
      "inbox.assign",
    ),
  );

  app.post(`${root}/inbox/threads/:threadId/pending`, (request, reply) =>
    act(request, reply, (m, threadId) =>
      onThread(m, threadId, (tx) => setThreadPending(tx, threadId, m.membership.id)),
    ),
  );

  app.post(`${root}/inbox/threads/:threadId/snooze`, (request, reply) =>
    act(request, reply, (m, threadId) => {
      const body = SnoozeRequest.parse(request.body);
      return onThread(m, threadId, (tx) =>
        snoozeThread(tx, { threadId, actor: m.membership.id, request: body, now: now() }),
      );
    }),
  );

  app.post(`${root}/inbox/threads/:threadId/resolve`, (request, reply) =>
    act(request, reply, (m, threadId) => {
      const body = ResolveRequest.parse(request.body);
      return onThread(m, threadId, async (tx) => {
        const state = await resolveThread(tx, {
          threadId,
          actor: m.membership.id,
          category: body.category,
          ...(body.summary ? { summary: body.summary } : {}),
          summaryRequired: false,
          now: now(),
        });
        await audit(tx, auditActor(m, request), {
          action: "thread.resolved",
          target: { type: "thread", id: threadId },
          meta: { category: body.category },
        });
        return state;
      });
    }),
  );

  app.post(`${root}/inbox/threads/:threadId/resume-ai`, (request, reply) =>
    act(request, reply, async (m, threadId) => {
      const released = await onThread(m, threadId, async (tx) => {
        const locked = await resumeAi(tx, { threadId, actor: m.membership.id });
        // Tell the agent what people said while it was paused, so it does not repeat or contradict them.
        const since = await messagesSince(tx, threadId, 0, 20);
        const said = since
          .filter((x) => x.authorType === "member" || x.authorType === "business_app")
          .map((x) => `- ${x.body ?? ""}`)
          .join("\n");
        const turn = await releaseAgentHandoff(tx, {
          agentConversationId: locked.thread.agentConversationId,
          note: said
            ? `Staff replies while you were paused:\n${said}`
            : "A person handed the conversation back to you.",
        });
        await audit(tx, auditActor(m, request), {
          action: "thread.ai_resumed",
          target: { type: "thread", id: threadId },
        });
        return turn;
      });
      if (released) await deps.enqueueTurn(released.conversationId);
    }),
  );

  app.post(`${root}/inbox/threads/:threadId/link-contact`, (request, reply) =>
    act(
      request,
      reply,
      (m, threadId) => {
        const body = LinkContactRequest.parse(request.body);
        return onThread(m, threadId, async (tx) => {
          await getContact(tx, body.contactId);
          await linkIdentityToContact(tx, threadId, body.contactId);
        });
      },
      "inbox.reply",
    ),
  );

  app.post(`${root}/inbox/threads/:threadId/read`, async (request, reply) => {
    const m = await member(request, reply, "inbox.read");
    const { threadId } = pathParams(Thread, request);
    const body = ReadBody.parse(request.body);
    await onThread(m, threadId, (tx) => markRead(tx, threadId, m.membership.id, body.seq));
    return reply.code(204).send();
  });

  app.post(`${root}/inbox/outbound/:outboundId/retry`, async (request, reply) => {
    const m = await member(request, reply, "inbox.reply");
    const { outboundId } = pathParams(Outbound, request);
    const body = RetryRequest.parse(request.body ?? {});
    const threadId = await db.withWorkspace(m.workspaceId, async (tx) => {
      const [row] = await tx
        .select({ threadId: outboundMessages.threadId })
        .from(outboundMessages)
        .where(eq(outboundMessages.id, outboundId));
      if (!row) throw new AppError("not_found");
      await assertThreadVisible(tx, row.threadId, viewerOf(m));
      await retryOutbound(tx, outboundId, body.confirmUnknown, now());
      await audit(tx, auditActor(m, request), {
        action: "message.retried",
        target: { type: "message", id: outboundId },
        meta: { confirmedUnknown: body.confirmUnknown },
      });
      return row.threadId;
    });
    await deps.enqueueOutbound(m.workspaceId, outboundId);
    await event(m.workspaceId, { type: "message.delivery", threadId: threadId as InboxEvent["threadId"] });
    return reply.code(202).send({ ok: true });
  });

  // The simulator: staff type as a customer to try an agent or a rule (ADR-114 §1). Never metered.
  app.post(`${root}/inbox/simulator/messages`, async (request, reply) => {
    const m = await member(request, reply, "inbox.reply");
    const body = SimulatorMessageRequest.parse(request.body);
    const channel = await db.withWorkspace(m.workspaceId, (tx) => getChannelRow(tx, body.channelId));
    if (channel.kind !== "simulator")
      throw new AppError(
        "validation_failed",
        {},
        { errors: [{ path: "channelId", code: "not_simulator", message: "Choose a simulator channel." }] },
      );
    const stamp = now();
    const applied = await applyBatch(db, {
      workspaceId: m.workspaceId,
      channelId: channel.id,
      kind: "simulator",
      now: stamp,
      batch: {
        messages: [
          {
            from: { externalId: body.customer, ...(body.name ? { name: body.name } : {}) },
            message: {
              providerMessageId: `sim:${randomBytes(8).toString("hex")}`,
              kind: "text",
              body: body.text,
              payload: {},
              sentAt: stamp,
              attachments: [],
            },
          },
        ],
        statuses: [],
        readWatermarks: [],
        echoes: [],
      },
    });
    for (const id of applied.turns) await deps.enqueueTurn(id);
    for (const e of applied.events) await event(m.workspaceId, e);
    return reply.code(202).send({ threadId: applied.events[0]?.threadId ?? null });
  });

  // Realtime: ids and sequence numbers only; the page refetches (ADR-114 §6). -----------------------

  app.get(`${root}/inbox/events`, async (request, reply) => {
    const m = await member(request, reply, "inbox.read");
    reply.hijack();
    const res = reply.raw;
    res.writeHead(200, { ...SSE_HEADERS, "x-request-id": request.id });
    res.write(": connected\n\n");
    const stop = await deps.subscribe(m.workspaceId, (e) => {
      res.write(sseFrame("inbox", e));
    });
    const beat = setInterval(() => res.write(": keep-alive\n\n"), 25_000);
    const close = () => {
      clearInterval(beat);
      void stop();
    };
    request.raw.on("close", close);
    request.raw.on("error", close);
  });
}
