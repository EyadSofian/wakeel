import { BridgeEvent, Problem } from "@wakeel/contracts";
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
