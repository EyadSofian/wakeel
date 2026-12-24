import type { CreateInboxAttachmentResponse, InboxAttachment } from "@wakeel/contracts/browser";
import { ApiError, api, isUnreachable, networkProblem, type Problem } from "@wakeel/web/api";
import { useSyncExternalStore } from "react";
import { onSessionChange } from "./session-change";

/** The server takes this many files in one reply. */
export const MAX_FILES = 10;

export interface Upload {
  key: string;
  file: File;
  state: "uploading" | "ready" | "failed";
  /** The stored attachment, once ready. */
  attachmentId?: string;
  /** The api's reason (`too_large`, `type_not_allowed`…), or `failed`. */
  reason?: string;
  /** Any other answer from the api, such as a full plan, shown in its own words. */
  problem?: Problem;
}

export type Send = (workspaceId: string, threadId: string, file: File) => Promise<string>;

const NONE: readonly Upload[] = [];

/**
 * Files being attached to a reply, per conversation. Like a draft it lives outside the composer, so
 * opening another conversation neither stops an upload nor moves the file there.
 */
export class Uploads {
  readonly #byThread = new Map<string, readonly Upload[]>();
  readonly #listeners = new Set<() => void>();
  readonly #send: Send;
  #next = 0;

  constructor(send: Send) {
    this.#send = send;
  }

  get(threadId: string): readonly Upload[] {
    return this.#byThread.get(threadId) ?? NONE;
  }

  /** Starts uploading; returns false when some were left out because the reply is full. */
  add(workspaceId: string, threadId: string, files: readonly File[]): boolean {
    const room = Math.max(0, MAX_FILES - this.get(threadId).length);
    const taken = files.slice(0, room).map((file): Upload => {
      this.#next += 1;
      return { key: `up_${this.#next}`, file, state: "uploading" };
    });
    this.#set(threadId, [...this.get(threadId), ...taken]);
    for (const u of taken) void this.#run(workspaceId, threadId, u);
    return taken.length === files.length;
  }

  retry(workspaceId: string, threadId: string, key: string): void {
    const found = this.get(threadId).find((u) => u.key === key);
    if (found?.state !== "failed") return;
    const again: Upload = { key, file: found.file, state: "uploading" };
    this.#replace(threadId, again);
    void this.#run(workspaceId, threadId, again);
  }

  remove(threadId: string, keys: readonly string[]): void {
    this.#set(
      threadId,
      this.get(threadId).filter((u) => !keys.includes(u.key)),
    );
  }

  clear(): void {
    this.#byThread.clear();
    this.#changed();
  }

  subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  async #run(workspaceId: string, threadId: string, u: Upload): Promise<void> {
    try {
      const attachmentId = await this.#send(workspaceId, threadId, u.file);
      this.#replace(threadId, { ...u, state: "ready", attachmentId });
    } catch (error) {
      const problem = error instanceof ApiError && !isUnreachable(error) ? error.problem : undefined;
      const reason = problem?.errors?.[0]?.code ?? "failed";
      this.#replace(threadId, { ...u, state: "failed", reason, ...(problem ? { problem } : {}) });
    }
  }

  /** A file removed while it uploaded stays removed. */
  #replace(threadId: string, u: Upload): void {
    const list = this.get(threadId);
    if (list.some((x) => x.key === u.key))
      this.#set(
        threadId,
        list.map((x) => (x.key === u.key ? u : x)),
      );
  }

  #set(threadId: string, list: readonly Upload[]): void {
    if (list.length === 0) this.#byThread.delete(threadId);
    else this.#byThread.set(threadId, list);
    this.#changed();
  }

  #changed(): void {
    for (const listener of this.#listeners) listener();
  }
}

/** Announces the file, puts its bytes in the object store, and has the server check them. */
async function send(workspaceId: string, threadId: string, file: File): Promise<string> {
  const inbox = `/v1/workspaces/${workspaceId}/inbox`;
  const { attachment, upload } = await api<CreateInboxAttachmentResponse>(
    "POST",
    `${inbox}/threads/${threadId}/attachments`,
    { fileName: file.name.slice(0, 255), mimeType: file.type || "application/octet-stream", sizeBytes: file.size },
  );
  const put = await fetch(upload.url, {
    method: upload.method,
    headers: upload.headers,
    body: file,
    credentials: "omit",
    redirect: "error",
  }).catch(() => undefined);
  if (!put?.ok) throw new ApiError(networkProblem());
  await api<InboxAttachment>("POST", `${inbox}/attachments/${attachment.id}/complete`);
  return attachment.id;
}

export const uploads = new Uploads(send);
onSessionChange(() => uploads.clear());

export const useUploads = (threadId: string): readonly Upload[] =>
  useSyncExternalStore(uploads.subscribe, () => uploads.get(threadId));
