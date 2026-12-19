import { chatwootClient } from "./chatwoot";
import type { AdapterConfig, RouterPair } from "./config";
import type { HttpCall } from "./http";
import type { Store } from "./store";

/**
 * ADR-110 §2: the inactivity note for router pairs. After a bot reply the conversation gets a timer;
 * a customer message cancels it. When it is due, one instance claims it, reads the conversation and,
 * only while the bot still owns it (its label is there) and it is not resolved, posts the note as a
 * private message and opens it for a person. A conversation already handed over gets nothing.
 */

/** How often a running adapter looks for due timers. */
export const INACTIVITY_POLL_MS = 15_000;
/** Most timers handled per pair in one poll; the rest wait for the next. */
const BATCH = 50;

export const inactivityKey = (pair: Pick<RouterPair, "id">) => `inactivity:${pair.id}`;

const ROUTER_CONVERSATION = /^chatwoot-conv-(\d+)$/;

/** The Chatwoot conversation number of a router conversation id, or undefined. */
export function routerConversationNumber(externalId: string): number | undefined {
  const m = ROUTER_CONVERSATION.exec(externalId);
  return m ? Number(m[1]) : undefined;
}

/** Starts or moves the conversation's timer after a bot reply; nothing for a pair without inactivity. */
export async function scheduleInactivity(pair: RouterPair, store: Store, now: number, conversation: number) {
  if (!pair.inactivity) return;
  await store.schedule(inactivityKey(pair), String(conversation), now + pair.inactivity.minutes * 60_000);
}

/** A customer message: the customer answered, so there is nothing to time out. */
export async function cancelInactivity(pair: RouterPair, store: Store, conversation: number) {
  if (!pair.inactivity) return;
  await store.cancel(inactivityKey(pair), String(conversation));
}

export interface InactivityDeps {
  config: AdapterConfig;
  store: Store;
  http: HttpCall;
  now: () => number;
  log: (level: "info" | "warn" | "error", message: string, data?: Record<string, unknown>) => void;
}

/** One poll over every router pair with inactivity. Never throws; failures are logged with a code. */
export async function runInactivity(deps: InactivityDeps): Promise<void> {
  for (const pair of deps.config.pairs) {
    if (pair.kind !== "router" || !pair.inactivity) continue;
    const { inactivity } = pair;
    const set = inactivityKey(pair);
    let due: string[];
    try {
      due = await deps.store.due(set, deps.now(), BATCH);
    } catch (error) {
      deps.log("error", "Could not read inactivity timers", {
        code: "router_inactivity_failed",
        pair: pair.id,
        error: describe(error),
      });
      continue;
    }
    const chatwoot = chatwootClient(
      {
        chatwootBaseUrl: pair.chatwootBaseUrl as string,
        chatwootAccountId: pair.chatwootAccountId as number,
        chatwootToken: pair.chatwootToken as string,
      },
      deps.http,
    );
    for (const member of due) {
      try {
        // Only the instance that removes the timer acts on it, so the note is posted once.
        if (!(await deps.store.take(set, member))) continue;
        const id = Number(member);
        const conversation = await chatwoot.conversation(id);
        if (conversation.status === "resolved" || !conversation.labels.includes(inactivity.label)) continue;
        await chatwoot.privateNote(id, inactivity.note);
        await chatwoot.setStatus(id, "open");
        deps.log("info", "Opened a conversation the customer stopped answering", { pair: pair.id, conversation: id });
      } catch (error) {
        // Not retried: a second note minutes later would mislead more than a missing one.
        deps.log("error", "Could not post the inactivity note", {
          code: "router_inactivity_failed",
          pair: pair.id,
          conversation: member,
          error: describe(error),
        });
      }
    }
  }
}

/** Error text without request bodies or headers, so the Chatwoot token never reaches the log. */
function describe(error: unknown): string {
  return error instanceof Error ? error.message : "unknown error";
}
