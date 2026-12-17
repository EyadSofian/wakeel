import type { ParsedBatch } from "@wakeel/channels";
import type { ChannelKind, InboxEvent, Json } from "@wakeel/contracts";
import type { Database } from "@wakeel/db";
import {
  applyProviderStatus,
  applyReadWatermark,
  forwardToAgent,
  handOffToPeople,
  recordEcho,
  recordInbound,
} from "../store/index";

/**
 * Applies what a driver parsed: messages into threads, provider statuses onto our sends, read
 * watermarks, and echoes from the provider's own app (ADR-114 §2 step 4). Each message is its own
 * transaction, so one bad message never blocks the rest of a webhook body; a replay is harmless
 * because every write is idempotent on the provider's message id.
 */

export interface ApplyResult {
  events: InboxEvent[];
  /** Runtime conversations to enqueue a turn for, after the writes have committed. */
  turns: string[];
  /** Messages that were new (not a replay). */
  stored: number;
  /** Messages that failed; the receipt is retried while any remain. */
  failed: number;
}

export async function applyBatch(
  db: Database,
  input: {
    workspaceId: string;
    channelId: string;
    kind: ChannelKind;
    batch: ParsedBatch;
    now: Date;
    defaultCountryCode?: string;
    onError?: (error: unknown) => void;
  },
): Promise<ApplyResult> {
  const out: ApplyResult = { events: [], turns: [], stored: 0, failed: 0 };
  const { workspaceId, channelId, now } = input;

  for (const m of input.batch.messages) {
    try {
      await db.withWorkspace(workspaceId, async (tx) => {
        const r = await recordInbound(tx, {
          channelId,
          from: m.from,
          message: {
            providerMessageId: m.message.providerMessageId,
            kind: m.message.kind,
            body: m.message.body,
            payload: m.message.payload as Record<string, Json>,
            ...(m.message.replyToProviderId ? { replyToProviderId: m.message.replyToProviderId } : {}),
            sentAt: m.message.sentAt,
            attachments: m.message.attachments.map((a) => ({
              mimeType: a.mimeType,
              ...(a.fileName ? { fileName: a.fileName } : {}),
              ...(a.sizeBytes !== undefined ? { sizeBytes: a.sizeBytes } : {}),
              ...(a.providerMediaId ? { providerMediaId: a.providerMediaId } : {}),
            })),
          },
          now,
          ...(input.defaultCountryCode ? { defaultCountryCode: input.defaultCountryCode } : {}),
        });
        if (r.duplicate) return;
        out.stored += 1;
        out.events.push({ type: "message.created", threadId: r.threadId as InboxEvent["threadId"], seq: r.seq });
        if (r.openedCycle) out.events.push({ type: "cycle.opened", threadId: r.threadId as InboxEvent["threadId"] });
        if (!r.forwardToAgent) return;
        const forwarded = await forwardToAgent(tx, { threadId: r.threadId, messageId: r.messageId, now });
        if (forwarded.forwarded) out.turns.push(forwarded.event.conversationId);
        else if (forwarded.skipped !== "no_agent") {
          const why = {
            bot_not_published: "The agent is not published yet, so a person needs to answer.",
            workspace_blocked: "This workspace cannot run agents right now, so a person needs to answer.",
          }[forwarded.skipped];
          await handOffToPeople(tx, r.threadId, why);
          out.events.push({ type: "thread.updated", threadId: r.threadId as InboxEvent["threadId"] });
        }
      });
    } catch (error) {
      out.failed += 1;
      input.onError?.(error);
    }
  }

  for (const e of input.batch.echoes) {
    try {
      const r = await db.withWorkspace(workspaceId, (tx) =>
        recordEcho(tx, {
          channelId,
          to: e.to,
          message: {
            ...(e.message.providerMessageId ? { providerMessageId: e.message.providerMessageId } : {}),
            kind: e.message.kind,
            body: e.message.body,
            payload: e.message.payload as Record<string, Json>,
            sentAt: e.message.sentAt,
          },
          now,
        }),
      );
      if (r && !r.duplicate)
        out.events.push({ type: "message.created", threadId: r.threadId as InboxEvent["threadId"] });
    } catch (error) {
      out.failed += 1;
      input.onError?.(error);
    }
  }

  for (const s of input.batch.statuses) {
    try {
      const r = await db.withWorkspace(workspaceId, (tx) =>
        applyProviderStatus(tx, {
          channelId,
          providerMessageId: s.providerMessageId,
          state: s.state === "sent" ? "sent" : s.state,
          ...(s.errorCode ? { errorCode: s.errorCode } : {}),
          ...(s.errorDetail ? { errorDetail: s.errorDetail } : {}),
        }),
      );
      if (r) out.events.push({ type: "message.delivery", threadId: r.threadId as InboxEvent["threadId"] });
    } catch (error) {
      out.failed += 1;
      input.onError?.(error);
    }
  }

  for (const w of input.batch.readWatermarks) {
    try {
      const threadId = await db.withWorkspace(workspaceId, (tx) =>
        applyReadWatermark(tx, { channelId, customerExternalId: w.customerExternalId, watermark: w.watermark }),
      );
      if (threadId) out.events.push({ type: "message.delivery", threadId: threadId as InboxEvent["threadId"] });
    } catch (error) {
      out.failed += 1;
      input.onError?.(error);
    }
  }
  return out;
}
