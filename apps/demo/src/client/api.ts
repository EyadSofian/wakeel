import { BridgeEvent, Problem } from "@wakeel/contracts/browser";
import { SseParser } from "@wakeel/ui";

/** What the page sends: a typed message or a picked button (apps/demo/src/server/server.ts). */
export type Outgoing = { type: "text"; text: string } | { type: "postback"; value: string; label: string };

export class DemoProblem extends Error {
  constructor(readonly problem: { title: string; fix?: string }) {
    super(problem.title);
  }
}

const OFFLINE = { title: "تعذّر الوصول إلى الخادم", fix: "تأكد من اتصالك بالإنترنت ثم أعد الإرسال." };

/**
 * Sends one message and calls `onEvent` for each Bridge event of the turn as the server streams it.
 * A frame that does not parse is skipped rather than breaking the conversation.
 */
export async function sendMessage(
  ids: { conversationId: string; userId: string },
  message: Outgoing,
  onEvent: (event: BridgeEvent) => void,
): Promise<void> {
  let res: Response;
  try {
    res = await fetch("api/messages", {
      method: "POST",
      headers: { "content-type": "application/json", accept: "text/event-stream" },
      body: JSON.stringify({ ...ids, message }),
    });
  } catch {
    throw new DemoProblem(OFFLINE);
  }
  if (!res.ok || !res.body) {
    const parsed = Problem.safeParse(await res.json().catch(() => undefined));
    throw new DemoProblem(parsed.success ? parsed.data : OFFLINE);
  }
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  const parser = new SseParser();
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    for (const frame of parser.feed(value)) {
      let json: unknown;
      try {
        json = JSON.parse(frame.data);
      } catch {
        continue;
      }
      const event = BridgeEvent.safeParse(json);
      if (event.success) onEvent(event.data);
    }
  }
}

/**
 * Follows a turn whose stream dropped (a phone switching apps or networks) until it ends: asks the
 * server for the turn every two seconds and hands over its events, which the transcript dedupes by id.
 * True when the turn ended; false on the time limit or when the server will not show the turn.
 */
export async function followTurn(
  ids: { conversationId: string },
  turnId: string,
  onEvent: (event: BridgeEvent) => void,
  options: {
    fetchFn?: typeof fetch;
    sleep?: (ms: number) => Promise<void>;
    now?: () => number;
    maxMs?: number;
  } = {},
): Promise<boolean> {
  const fetchFn = options.fetchFn ?? fetch;
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const now = options.now ?? Date.now;
  const until = now() + (options.maxMs ?? 180_000);
  const url = `api/turns/${encodeURIComponent(turnId)}?conversation=${encodeURIComponent(ids.conversationId)}`;
  while (now() < until) {
    let res: Response | undefined;
    try {
      res = await fetchFn(url, { headers: { accept: "application/json" } });
    } catch {
      // Offline for a moment: try again on the next tick.
    }
    if (res?.status === 404) return false;
    if (res?.ok) {
      const body = (await res.json().catch(() => undefined)) as { status?: unknown; events?: unknown } | undefined;
      for (const raw of Array.isArray(body?.events) ? body.events : []) {
        const event = BridgeEvent.safeParse(raw);
        if (event.success) onEvent(event.data);
      }
      if (body?.status && body.status !== "running") return true;
    }
    await sleep(2_000);
  }
  return false;
}
