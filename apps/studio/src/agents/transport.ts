import { BridgeEvent, Problem } from "@wakeel/contracts/browser";
import { SseParser } from "@wakeel/ui";
import { ApiError, csrfHeaders, networkProblem } from "../api/client";

/**
 * The test chat's streamed requests (ADR-025's emulator path, used by agents): POST with
 * `Accept: text/event-stream`, read the body as it arrives (`EventSource` can neither POST nor send
 * the CSRF header), and hand each Bridge event to `onEvent`. A frame that does not parse is skipped.
 */
export async function streamBridge(path: string, body: unknown, onEvent: (event: BridgeEvent) => void): Promise<void> {
  let res: Response;
  try {
    res = await fetch(path, {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json", accept: "text/event-stream", ...csrfHeaders() },
      body: JSON.stringify(body),
    });
  } catch {
    throw new ApiError(networkProblem());
  }
  if (!res.ok) {
    const parsed = Problem.safeParse(await res.json().catch(() => undefined));
    throw new ApiError(parsed.success ? parsed.data : networkProblem());
  }
  if (!res.body) return;
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  const parser = new SseParser();
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    for (const frame of parser.feed(value)) {
      if (frame.event === "trace.span") continue;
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
