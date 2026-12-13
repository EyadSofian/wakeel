import { AGENT_MAIN, type AgentRunEvent, type CardBody } from "@wakeel/contracts";
import { createDeltaPublisher, DELTA_MIN_INTERVAL_MS, type DeltaClock } from "../turn/deltas";

/** The run events channel the Studio's live run view reads (ADR-079). */
export const agentEventsChannel = (conversationId: string) => `agent-events:${conversationId}`;

/** The longest partial text a delta carries (`MessageDeltaEvent.data.text`). */
const MAX_DELTA_TEXT = 16_000;

type TokenEvent = Extract<AgentRunEvent, { type: "token" }>;

export interface AgentDeltas {
  /** Every run event of the turn, in order. Tokens are batched; anything else goes at once. */
  event(event: AgentRunEvent): void;
  /** Sends what is pending; later events are dropped. Call when the turn ends. */
  close(): void;
}

/**
 * Publishes an agent turn's run as it happens (ADR-079, ADR-091):
 *
 * - The main agent's reply text goes to `conversation-deltas:<conversation>` through the same
 *   publisher as the Autonomous Node, so SSE readers get the whole text so far at a steady pace
 *   (`deltaInterval`) instead of one frame per model token.
 * - Run events go to `agent-events:<conversation>`. Tokens written within one window are merged per
 *   step into one token event; any other event first sends the tokens before it, so the run view
 *   sees everything in the order it happened.
 *
 * Publishing is best-effort: a failure is reported through `onError`, never thrown into the turn.
 */
export function createAgentDeltas(opts: {
  conversationId: string;
  turnId: string;
  publish: (channel: string, message: string) => Promise<void>;
  clock: DeltaClock;
  onError: (err: unknown) => void;
}): AgentDeltas {
  const runChannel = agentEventsChannel(opts.conversationId);
  const reply = createDeltaPublisher(opts);
  const texts = new Map<string, string>();
  const cards = new Map<string, CardBody[]>();
  let tokens: TokenEvent[] = [];
  let timer: unknown;
  let closed = false;

  const publishRun = (event: AgentRunEvent) =>
    opts.publish(runChannel, JSON.stringify({ turnId: opts.turnId, event })).catch((err: unknown) => opts.onError(err));

  const sendTokens = () => {
    if (timer !== undefined) opts.clock.clearTimeout(timer as never);
    timer = undefined;
    const batch = tokens;
    tokens = [];
    for (const t of batch) void publishRun(t);
  };

  const addToken = (event: TokenEvent) => {
    const last = tokens.at(-1);
    if (last && last.stepId === event.stepId && last.agent === event.agent)
      tokens[tokens.length - 1] = { ...last, text: last.text + event.text };
    else tokens.push(event);
    timer ??= opts.clock.setTimeout(sendTokens, DELTA_MIN_INTERVAL_MS);
  };

  return {
    event(event) {
      if (closed) return;
      if (event.type === "token") {
        addToken(event);
        if (event.agent !== AGENT_MAIN) return;
        const text = ((texts.get(event.stepId) ?? "") + event.text).slice(0, MAX_DELTA_TEXT);
        texts.set(event.stepId, text);
        const shown = cards.get(event.stepId);
        reply.partial({ key: `${opts.turnId}:${event.stepId}`, index: 0, text, ...(shown ? { cards: shown } : {}) });
        return;
      }
      if (event.type === "cards") {
        // ADR-093 §4: finished cards ride on the step's delta at once, and on every delta after it.
        cards.set(event.stepId, event.cards);
        reply.partial({
          key: `${opts.turnId}:${event.stepId}`,
          index: 0,
          text: texts.get(event.stepId) ?? "",
          cards: event.cards,
        });
        void publishRun(event);
        return;
      }
      // A step, tool or the run ending: what was written before it is shown before it.
      reply.flush();
      sendTokens();
      void publishRun(event);
    },
    close() {
      if (closed) return;
      reply.close();
      sendTokens();
      closed = true;
    },
  };
}
