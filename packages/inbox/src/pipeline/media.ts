import {
  type ChannelDriver,
  type DownloadPort,
  DownloadTooLarge,
  driverFor,
  type HttpPort,
  type MediaResult,
} from "@wakeel/channels";
import { AppError, type ChannelKind, type InboxEvent, type Json } from "@wakeel/contracts";
import { type Database, deleteFile, type Keyring, type ObjectStore, workspaceBlock } from "@wakeel/db";
import { baseMime, readable } from "../files";
import {
  type DueMedia,
  forgetInboxFile,
  leaseMedia,
  mediaDone,
  mediaFailed,
  mediaStored,
  openChannelSecrets,
  releaseHeld,
  reserveMedia,
  unusedInboxFile,
} from "../store/index";

/**
 * One customer file, end to end (ADR-133 §1 and §3): lease → fetch from the provider → store → read it
 * for the agent if the agent is waiting → give the agent the held messages. Provider, store and model
 * calls happen outside any transaction.
 */

export interface MediaDeps {
  db: Database;
  keyring: Keyring;
  objectStore: ObjectStore;
  http: (workspaceId: string) => HttpPort;
  download: (workspaceId: string) => DownloadPort;
  /** Turns a picture or a recording into text; null when it says nothing or cannot be read. */
  understand: (input: {
    kind: "image" | "audio";
    bytes: Uint8Array;
    mimeType: string;
    workspaceId: string;
    botId: string | null;
  }) => Promise<string | null>;
  now: () => Date;
  driver?: (kind: ChannelKind) => ChannelDriver | undefined;
  log?: (message: string, fields: Record<string, unknown>) => void;
}

export interface MediaReport {
  outcome: "skipped" | "stored" | "failed" | "retry_later";
  events: InboxEvent[];
  /** Runtime conversations to enqueue a turn for. */
  turns: string[];
  retryAt?: Date;
}

/** `image/*` is Messenger's way of not saying; the download's own type is better when it is real. */
function typeOf(declared: string, received: string | null): string {
  const got = received ? baseMime(received) : "";
  const said = baseMime(declared);
  if (!got || got === "application/octet-stream" || got === "text/html") {
    return said.endsWith("/*") ? "application/octet-stream" : said;
  }
  return got;
}

async function fetchFile(deps: MediaDeps, workspaceId: string, due: DueMedia): Promise<MediaResult> {
  const { attachment, channel } = due;
  const download = deps.download(workspaceId);
  try {
    if (attachment.providerMediaId) {
      const driver = (deps.driver ?? driverFor)(channel.kind as ChannelKind);
      if (!driver?.fetchMedia) return { ok: false, code: "unavailable", retry: false };
      const secrets = await deps.db.withWorkspace(workspaceId, (tx) => openChannelSecrets(tx, deps.keyring, channel));
      return await driver.fetchMedia(attachment.providerMediaId, {
        secrets,
        settings: channel.settings as Record<string, Json>,
        http: deps.http(workspaceId),
        download,
      });
    }
    // Recorded before links were kept, or the provider sent neither an id nor a link.
    if (!attachment.providerUrl) return { ok: false, code: "unavailable", retry: false };
    const file = await download({ url: attachment.providerUrl });
    if (file.status === 200) return { ok: true, bytes: file.bytes, mimeType: file.mimeType };
    if (file.status === 403 || file.status === 404 || file.status === 410) {
      return { ok: false, code: "expired", retry: false };
    }
    return { ok: false, code: "unavailable", retry: file.status >= 500 || file.status === 429 };
  } catch (error) {
    if (error instanceof DownloadTooLarge) return { ok: false, code: "too_large", retry: false };
    deps.log?.("customer file not fetched", { attachmentId: attachment.id, err: error });
    return { ok: false, code: "unavailable", retry: true };
  }
}

async function readForAgent(
  deps: MediaDeps,
  workspaceId: string,
  due: DueMedia,
  bytes: Uint8Array,
  mimeType: string,
): Promise<string | null> {
  const kind = readable(mimeType);
  const sticker = (due.message.payload as Record<string, Json>)["sticker"] === true;
  // Read only for an agent that is waiting: when a person holds the conversation nobody pays for it.
  if (!kind || sticker || due.message.agentHoldUntil === null) return null;
  if ((await deps.db.withWorkspace(workspaceId, (tx) => workspaceBlock(tx, deps.now()))) !== undefined) return null;
  try {
    return await deps.understand({ kind, bytes, mimeType, workspaceId, botId: due.channel.botId });
  } catch (error) {
    // The agent is told it could not be read; the file itself is stored and visible to people.
    deps.log?.("customer file not read", { attachmentId: due.attachment.id, err: error });
    return null;
  }
}

export async function processMedia(deps: MediaDeps, workspaceId: string, attachmentId: string): Promise<MediaReport> {
  const due = await deps.db.withWorkspace(workspaceId, (tx) => leaseMedia(tx, attachmentId, deps.now()));
  if (!due) return { outcome: "skipped", events: [], turns: [] };
  const threadId = due.message.threadId as InboxEvent["threadId"];
  const changed: InboxEvent = { type: "thread.updated", threadId };
  const release = () => releaseThread(deps, workspaceId, threadId);

  const fail = async (code: string, retry: boolean): Promise<MediaReport> => {
    const retryAt = await deps.db.withWorkspace(workspaceId, (tx) =>
      mediaFailed(tx, due.attachment, { code, retry }, deps.now()),
    );
    if (retryAt) return { outcome: "retry_later", events: [], turns: [], retryAt };
    const released = await release();
    return { outcome: "failed", events: [changed], turns: released.turns };
  };

  const fetched = await fetchFile(deps, workspaceId, due);
  if (!fetched.ok) return fail(fetched.code, fetched.retry);
  if (fetched.bytes.byteLength === 0) return fail("unavailable", true);
  const mimeType = typeOf(due.attachment.mimeType, fetched.mimeType);

  let stored = false;
  try {
    const file = await deps.db.withWorkspace(workspaceId, (tx) =>
      reserveMedia(tx, {
        workspaceId,
        attachment: due.attachment,
        mimeType,
        size: fetched.bytes.byteLength,
        now: deps.now(),
      }),
    );
    // A crash from here on leaves an unused file, which the cleanup finds.
    await deps.objectStore.put(file.key, fetched.bytes, mimeType);
    stored = await deps.db.withWorkspace(workspaceId, (tx) => mediaStored(tx, due.attachment, file));
    if (!stored) {
      await deps.objectStore.delete(file.key);
      await deps.db.withWorkspace(workspaceId, (tx) => deleteFile(tx, file.id));
    }
  } catch (error) {
    // The plan's storage is full: trying again will not help, and the customer's text still arrives.
    if (error instanceof AppError) return fail("storage_full", false);
    deps.log?.("customer file not stored", { attachmentId, err: error });
    return fail("unavailable", true);
  }
  if (!stored) return { outcome: "skipped", events: [], turns: [] };

  const understanding = await readForAgent(deps, workspaceId, due, fetched.bytes, mimeType);
  await deps.db.withWorkspace(workspaceId, (tx) => mediaDone(tx, attachmentId, understanding, deps.now()));
  const released = await release();
  return { outcome: "stored", events: [changed], turns: released.turns };
}

/** Gives the agent what was held for it, when nothing it waits for is left (ADR-133 §3). */
export async function releaseThread(
  deps: Pick<MediaDeps, "db" | "now">,
  workspaceId: string,
  threadId: string,
): Promise<{ turns: string[]; events: InboxEvent[] }> {
  const out = await deps.db.withWorkspace(workspaceId, (tx) => releaseHeld(tx, threadId, deps.now()));
  return {
    turns: out.turns,
    events: out.handedOff ? [{ type: "thread.updated", threadId: threadId as InboxEvent["threadId"] }] : [],
  };
}

/** Deletes inbox files older than a day that no message carries. Returns how many were removed. */
export async function removeUnusedFiles(
  deps: Pick<MediaDeps, "db" | "objectStore">,
  now: Date,
  limit = 200,
): Promise<number> {
  const before = new Date(now.getTime() - 24 * 3_600_000);
  let removed = 0;
  for (const { fileId, workspaceId } of await deps.db.lookup.inboxFilesUnused(before, limit)) {
    const file = await deps.db.withWorkspace(workspaceId, (tx) => unusedInboxFile(tx, fileId));
    if (!file) continue;
    // The object first: if the row went first, a failed delete would leave bytes nothing points to.
    await deps.objectStore.delete(file.key);
    await deps.db.withWorkspace(workspaceId, (tx) => forgetInboxFile(tx, fileId));
    removed += 1;
  }
  return removed;
}
