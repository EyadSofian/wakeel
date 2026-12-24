import { type ChannelDriver, driverFor, type HttpPort, type OutboundCommand, type SendResult } from "@wakeel/channels";
import type { ChannelKind, InboxEvent, Json } from "@wakeel/contracts";
import { type Database, inboxMessages, type Keyring, type ObjectStore } from "@wakeel/db";
import { eq } from "drizzle-orm";
import {
  type DueSend,
  finishOutbound,
  leaseOutbound,
  openChannelSecrets,
  revalidateSend,
  sendContextOf,
} from "../store/index";

/**
 * One outbound send, end to end (ADR-114 §4): lease → re-validate → driver → one recorded outcome.
 * The provider call happens outside any transaction, so a slow provider never holds a lock.
 */

export interface SendDeps {
  db: Database;
  keyring: Keyring;
  http: (workspaceId: string) => HttpPort;
  now: () => Date;
  owner: string;
  /** Signs the link a provider fetches a member's file from. */
  objectStore: Pick<ObjectStore, "presignGet">;
  /** Overrides the registry (tests). */
  driver?: (kind: ChannelKind) => ChannelDriver | undefined;
  log?: (message: string, fields: Record<string, unknown>) => void;
}

export interface SendReport {
  outcome: "skipped" | "cancelled" | "sent" | "rejected" | "retry_later" | "unknown" | "lease_lost";
  events: InboxEvent[];
  /** When a retry should run, for a delayed job. */
  retryAt?: Date;
}

const asRecord = (value: unknown): Record<string, Json> =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, Json>) : {};

/** How long a provider may take to fetch a file we link to (ADR-133 §2). */
const FILE_LINK_SECONDS = 3600;

/** What the provider is asked to send for a stored message; `fileUrl` is the signed link of its file. */
export function toCommand(due: DueSend, replyToProviderId: string | null, fileUrl?: string): OutboundCommand {
  const payload = asRecord(due.message.payload);
  const media: Record<string, Json> =
    due.file && fileUrl ? { url: fileUrl, name: due.file.name, mime: due.file.mime } : asRecord(payload["media"]);
  const location = asRecord(payload["location"]);
  const template = asRecord(payload["template"]);
  const options = Array.isArray(payload["options"])
    ? (payload["options"] as Record<string, Json>[]).map((o) => ({
        label: String(o["label"] ?? ""),
        value: String(o["value"] ?? ""),
      }))
    : [];
  const kind = due.message.kind;
  const cmdKind: OutboundCommand["kind"] =
    kind === "image" ||
    kind === "video" ||
    kind === "audio" ||
    kind === "file" ||
    kind === "location" ||
    kind === "template"
      ? kind
      : "text";
  return {
    to: due.identity.externalId,
    clientKey: due.outbound.clientKey,
    messageId: due.message.id,
    kind: cmdKind,
    body: due.message.body ?? "",
    ...(typeof media["url"] === "string"
      ? {
          media: {
            url: media["url"],
            ...(typeof media["name"] === "string" ? { name: media["name"] } : {}),
            ...(typeof media["mime"] === "string" ? { mime: media["mime"] } : {}),
          },
        }
      : {}),
    ...(typeof location["latitude"] === "number" && typeof location["longitude"] === "number"
      ? {
          location: {
            latitude: location["latitude"],
            longitude: location["longitude"],
            ...(typeof location["title"] === "string" ? { title: location["title"] } : {}),
          },
        }
      : {}),
    ...(options.length ? { options } : {}),
    ...(payload["humanAgentTag"] === true ? { humanAgentTag: true } : {}),
    ...(typeof template["name"] === "string"
      ? {
          template: {
            name: template["name"],
            language: String(template["language"] ?? "ar"),
            params: Array.isArray(template["params"]) ? template["params"].map(String) : [],
            ...(Array.isArray(template["names"]) ? { names: template["names"].map(String) } : {}),
          },
        }
      : {}),
    ...(replyToProviderId ? { replyToProviderId } : {}),
  };
}

export async function dispatchOutbound(deps: SendDeps, workspaceId: string, outboundId: string): Promise<SendReport> {
  const now = deps.now();
  const due = await deps.db.withWorkspace(workspaceId, (tx) => leaseOutbound(tx, outboundId, deps.owner, now));
  if (!due) return { outcome: "skipped", events: [] };
  const event: InboxEvent = {
    type: "message.delivery",
    threadId: due.thread.id as InboxEvent["threadId"],
    seq: due.message.seq,
  };

  const record = (outcome: Parameters<typeof finishOutbound>[3]) =>
    deps.db.withWorkspace(workspaceId, (tx) => finishOutbound(tx, outboundId, due.epoch, outcome, deps.now()));

  const ctx = await deps.db.withWorkspace(workspaceId, (tx) => sendContextOf(tx, due, now));
  const cancel = revalidateSend(ctx);
  if (cancel) {
    const kept = await record({ kind: "cancelled", code: cancel });
    return { outcome: kept ? "cancelled" : "lease_lost", events: kept ? [event] : [] };
  }

  const driver = (deps.driver ?? driverFor)(due.channel.kind as ChannelKind);
  if (!driver) {
    const kept = await record({
      kind: "rejected",
      code: "channel_not_available",
      detail: "This channel type cannot send yet.",
    });
    return { outcome: kept ? "rejected" : "lease_lost", events: kept ? [event] : [] };
  }

  const { secrets, replyTo } = await deps.db.withWorkspace(workspaceId, async (tx) => {
    const opened = await openChannelSecrets(tx, deps.keyring, due.channel);
    let replyProvider: string | null = null;
    if (due.message.replyToId) {
      const [r] = await tx
        .select({ id: inboxMessages.providerMessageId })
        .from(inboxMessages)
        .where(eq(inboxMessages.id, due.message.replyToId));
      replyProvider = r?.id ?? null;
    }
    return { secrets: opened, replyTo: replyProvider };
  });

  const fileUrl = due.file
    ? await deps.objectStore.presignGet(due.file.key, { ttlSeconds: FILE_LINK_SECONDS })
    : undefined;
  let result: SendResult;
  try {
    result = await driver.send(toCommand(due, replyTo, fileUrl), {
      secrets,
      settings: asRecord(due.channel.settings),
      http: deps.http(workspaceId),
    });
  } catch (error) {
    // A driver that throws leaves us unable to say the message was not delivered.
    result = { outcome: "unknown", detail: error instanceof Error ? error.message : "The send did not complete." };
  }

  const kept = await record(
    result.outcome === "sent"
      ? { kind: "sent", providerMessageId: result.providerMessageId }
      : result.outcome === "rejected"
        ? { kind: "rejected", code: result.code, detail: result.detail }
        : result.outcome === "retry_later"
          ? { kind: "retry_later", code: result.code, detail: result.detail }
          : { kind: "unknown", detail: result.detail },
  );
  if (!kept) return { outcome: "lease_lost", events: [] };
  return { outcome: result.outcome, events: [event] };
}
