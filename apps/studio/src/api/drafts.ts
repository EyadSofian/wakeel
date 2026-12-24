import { useSyncExternalStore } from "react";
import { onSessionChange } from "./session-change";

export type DraftKind = "reply" | "note";

/**
 * What a member has typed and not sent, per conversation and apart for a reply and a private note,
 * so neither one customer's text nor a note meant for the team can end up in a reply. It lives
 * outside the composer, which is remounted for every conversation, and in memory only.
 */
export class Drafts {
  readonly #text = new Map<string, string>();
  readonly #keys = new Map<string, { content: string; key: string }>();
  readonly #listeners = new Set<() => void>();

  get(threadId: string, kind: DraftKind): string {
    return this.#text.get(`${kind}:${threadId}`) ?? "";
  }

  set(threadId: string, kind: DraftKind, text: string): void {
    const id = `${kind}:${threadId}`;
    if (text === "") this.#text.delete(id);
    else this.#text.set(id, text);
    this.#changed();
  }

  /**
   * The idempotency key for sending `body`: the same text keeps its key until it is accepted, so
   * sending again after a dropped connection is not a second message, even from a reopened thread.
   * `files` are part of what is sent: the same text with another file is another message.
   */
  keyFor(threadId: string, body: string, files: readonly string[] = []): string {
    const held = this.#keys.get(threadId);
    const content = contentOf(body, files);
    if (held?.content === content) return held.key;
    const key = clientKey();
    this.#keys.set(threadId, { content, key });
    return key;
  }

  /** The server took `body`. Text typed since then is a new draft and stays. */
  accepted(threadId: string, kind: DraftKind, body: string, files: readonly string[] = []): void {
    if (kind === "reply" && this.#keys.get(threadId)?.content === contentOf(body, files)) this.#keys.delete(threadId);
    if (this.get(threadId, kind).trim() === body) this.set(threadId, kind, "");
  }

  /** Signing in or out: the next person on this tab must not find the last one's drafts. */
  clear(): void {
    this.#text.clear();
    this.#keys.clear();
    this.#changed();
  }

  subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  #changed(): void {
    for (const listener of this.#listeners) listener();
  }
}

const contentOf = (body: string, files: readonly string[]) => JSON.stringify([body, ...files]);

export const drafts = new Drafts();
onSessionChange(() => drafts.clear());

export const useDraft = (threadId: string, kind: DraftKind): string =>
  useSyncExternalStore(drafts.subscribe, () => drafts.get(threadId, kind));

/** A new idempotency key for a message. */
export function clientKey(): string {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  return `ck_${Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("")}`;
}
