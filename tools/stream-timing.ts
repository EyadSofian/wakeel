/**
 * `pnpm stream:timing [worker|redis] [--json <file>]` (ADR-091): how a streamed reply's text travels
 * from the model to the SSE reader, measured hop by hop for an Arabic and an English reply.
 *
 * - `worker` (default) replays a timed model stream through the worker's delta publishing on a fake
 *   clock and reports what it would publish: how often, how much new text per delta, how many bytes
 *   the SSE frames weigh. Deterministic, so it is the before/after comparison for the server side.
 * - `redis` replays those publishes in real time through a real Redis (`REDIS_URL`), the API's
 *   `Signals` subscriber and an HTTP server writing the frames as `apps/api` does, and reads them back
 *   with `fetch`, as the Studio does. It reports what the reader saw: latency added, gaps, and how
 *   many frames arrived glued together in one read.
 *
 * - `frames --json <file>` writes, for each path and reply, the SSE frames the Studio's test chat
 *   would receive and when, for the browser measurement (`apps/studio/tests/stream-timing.spec.ts`).
 *
 * Not part of `pnpm check`: it measures, it does not assert.
 */
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { parseDeltaMessage, sseFrame, toDeltaEvent } from "@wakeel/bridge";
import { API_VERSION, newId } from "@wakeel/contracts";
import { FakeClock, modelStream, STREAM_REPLIES, type TimedChunk } from "@wakeel/testing";
import { Redis } from "ioredis";
import { Signals } from "../apps/api/src/routes/bridge/signals";
import { createAgentDeltas } from "../apps/worker/src/agent/deltas";
import { createDeltaPublisher } from "../apps/worker/src/turn/deltas";

const ENVELOPE = {
  connectionId: "conn_01m9es2j2qzp9vvvrfg07epa14",
  botId: "bot_01m9es2j2qzp9vvvrfg07epa1b",
  conversation: { id: "conv_01m9es2j2qzp9vvvrfg07epa1c", externalId: "test-1" },
  user: { id: "eu_01m9es2j2qzp9vvvrfg07epa15", externalId: "builder" },
};
const TURN = "turn_01m9es2j2qzp9vvvrfg07epa10";
const CONV = ENVELOPE.conversation.id;

export interface Publish {
  atMs: number;
  channel: string;
  message: string;
}

type Path = "agent-before" | "agent-after" | "autonomy";

/**
 * The agent path as it was at main `ba9693cd` (`apps/worker/src/agent/turn.ts:169-185`): every model
 * token is published at once, carrying the whole text so far, on the delta channel and on the run
 * events channel.
 */
function agentBefore(chunks: TimedChunk[]): Publish[] {
  const out: Publish[] = [];
  let text = "";
  for (const c of chunks) {
    const event = { type: "token", stepId: "main:1", agent: "main", text: c.text };
    out.push({ atMs: c.atMs, channel: `agent-events:${CONV}`, message: JSON.stringify({ turnId: TURN, event }) });
    text += c.text;
    out.push({
      atMs: c.atMs,
      channel: `conversation-deltas:${CONV}`,
      message: JSON.stringify({ turnId: TURN, key: `${TURN}:main:1`, index: 0, text }),
    });
  }
  return out;
}

/** Runs `chunks` through a publisher that takes a clock, returning what it published and when. */
async function onFakeClock(
  chunks: TimedChunk[],
  make: (
    clock: FakeClock,
    publish: (channel: string, message: string) => Promise<void>,
  ) => {
    feed(chunk: TimedChunk): void;
    close(): void;
  },
): Promise<Publish[]> {
  const clock = new FakeClock(0);
  const out: Publish[] = [];
  const target = make(clock, async (channel, message) => {
    out.push({ atMs: clock.now(), channel, message });
  });
  for (const c of chunks) {
    await clock.advance(c.atMs - clock.now());
    target.feed(c);
  }
  await clock.advance(0);
  target.close();
  await clock.advance(0);
  return out;
}

export async function workerPublishes(path: Path, chunks: TimedChunk[]): Promise<Publish[]> {
  if (path === "agent-before") return agentBefore(chunks);
  if (path === "autonomy")
    return onFakeClock(chunks, (clock, publish) => {
      const publisher = createDeltaPublisher({ conversationId: CONV, turnId: TURN, publish, clock, onError: () => {} });
      let text = "";
      return {
        feed: (c) => {
          text += c.text;
          publisher.partial({ key: `${TURN}:1:0`, index: 0, text });
        },
        close: () => publisher.close(),
      };
    });
  return onFakeClock(chunks, (clock, publish) => {
    const deltas = createAgentDeltas({ conversationId: CONV, turnId: TURN, publish, clock, onError: () => {} });
    return {
      feed: (c) => deltas.event({ type: "token", stepId: "main:1", agent: "main", text: c.text }),
      close: () => deltas.close(),
    };
  });
}

/** Text deltas only, as SSE frames the API would write. */
function deltaFrames(publishes: Publish[]) {
  let previous = "";
  return publishes.flatMap((p) => {
    if (!p.channel.startsWith("conversation-deltas:")) return [];
    const delta = parseDeltaMessage(p.message);
    if (!delta) return [];
    const frame = sseFrame("message.delta", toDeltaEvent(delta, ENVELOPE, new Date(0)));
    const added = [...delta.text].length - [...previous].length;
    previous = delta.text;
    return [{ atMs: p.atMs, added, bytes: Buffer.byteLength(frame) }];
  });
}

const pct = (xs: number[], p: number) => {
  if (xs.length === 0) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))] as number;
};
const round = (n: number) => Math.round(n * 10) / 10;

export function summarise(frames: { atMs: number; added: number; bytes: number }[], firstModelMs = 0) {
  const gaps = frames.slice(1).map((f, i) => f.atMs - (frames[i] as { atMs: number }).atMs);
  return {
    deltas: frames.length,
    firstMs: round((frames[0]?.atMs ?? 0) - firstModelMs),
    gapMedianMs: round(pct(gaps, 50)),
    gapP95Ms: round(pct(gaps, 95)),
    gapMaxMs: round(Math.max(0, ...gaps)),
    charsMedian: pct(
      frames.map((f) => f.added),
      50,
    ),
    charsMax: Math.max(0, ...frames.map((f) => f.added)),
    kilobytes: round(frames.reduce((a, f) => a + f.bytes, 0) / 1024),
  };
}

async function worker() {
  const rows: Record<string, unknown>[] = [];
  for (const lang of ["arabic", "english"] as const)
    for (const cadence of ["steady", "clumpy"] as const) {
      const chunks = modelStream(STREAM_REPLIES[lang], { cadence });
      const model = summarise(chunks.map((c) => ({ atMs: c.atMs, added: [...c.text].length, bytes: 0 })));
      rows.push({ hop: "model", path: "-", lang, cadence, ...model, kilobytes: "-" });
      for (const path of ["agent-before", "agent-after", "autonomy"] as const) {
        const publishes = await workerPublishes(path, chunks);
        const runEvents = publishes.filter((p) => p.channel.startsWith("agent-events:")).length;
        rows.push({ hop: "worker", path, lang, cadence, ...summarise(deltaFrames(publishes)), runEvents });
      }
    }
  return rows;
}

/** Replays the worker's publishes through Redis and an SSE response, reading them back with fetch. */
async function redis() {
  const url = process.env["REDIS_URL"] ?? "redis://127.0.0.1:6379";
  const publisher = new Redis(url);
  const subscriber = new Redis(url);
  const signals = new Signals(subscriber);
  const rows: Record<string, unknown>[] = [];
  try {
    for (const lang of ["arabic", "english"] as const)
      for (const path of ["agent-before", "agent-after"] as const) {
        const chunks = modelStream(STREAM_REPLIES[lang], { cadence: "steady" });
        const publishes = (await workerPublishes(path, chunks)).filter((p) =>
          p.channel.startsWith("conversation-deltas:"),
        );
        if (publishes.length === 0) continue;
        const sentAt = new Map<string, number>();
        // The API's SSE handler: every delta on the channel becomes a frame, written at once.
        // Subscribed before the headers go, as the API does, so no publish is missed.
        const server = createServer(async (_req, res) => {
          const stop = await signals.listen(`conversation-deltas:${CONV}`, (raw) => {
            const delta = parseDeltaMessage(raw);
            if (delta) res.write(sseFrame("message.delta", toDeltaEvent(delta, ENVELOPE, new Date())));
          });
          res.on("close", () => void stop());
          res.writeHead(200, { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-store" });
          // Node holds the headers until the first write; the reader should not wait for a delta.
          res.flushHeaders();
        });
        await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
        const port = (server.address() as AddressInfo).port;
        const response = await fetch(`http://127.0.0.1:${port}/`);
        const reader = (response.body as ReadableStream<Uint8Array>).pipeThrough(new TextDecoderStream()).getReader();
        const t0 = performance.now();
        // Publish on the worker's schedule, in real time.
        const sending = (async () => {
          for (const p of publishes) {
            const wait = t0 + p.atMs - performance.now();
            if (wait > 0) await new Promise((r) => setTimeout(r, wait));
            sentAt.set(JSON.parse(p.message).text as string, performance.now() - t0);
            await publisher.publish(p.channel, p.message);
          }
        })();
        const seen: { atMs: number; added: number; bytes: number; latency: number }[] = [];
        let reads = 0;
        let buffer = "";
        let previous = "";
        const last = JSON.parse((publishes.at(-1) as Publish).message).text as string;
        while (previous !== last) {
          const { value, done } = await reader.read();
          if (done) break;
          reads++;
          buffer += value;
          const now = performance.now() - t0;
          let end = buffer.indexOf("\n\n");
          while (end !== -1) {
            const frame = buffer.slice(0, end);
            buffer = buffer.slice(end + 2);
            const data = frame.split("\n").find((l) => l.startsWith("data: "));
            if (data) {
              const text = (JSON.parse(data.slice(6)) as { data: { text: string } }).data.text;
              seen.push({
                atMs: now,
                added: [...text].length - [...previous].length,
                bytes: Buffer.byteLength(frame) + 2,
                latency: now - (sentAt.get(text) ?? now),
              });
              previous = text;
            }
            end = buffer.indexOf("\n\n");
          }
        }
        await sending;
        await reader.cancel();
        server.closeAllConnections();
        server.close();
        rows.push({
          hop: "redis+sse",
          path,
          lang,
          cadence: "steady",
          ...summarise(seen),
          latencyP50Ms: round(
            pct(
              seen.map((s) => s.latency),
              50,
            ),
          ),
          latencyMaxMs: round(Math.max(...seen.map((s) => s.latency))),
          framesPerRead: round(seen.length / Math.max(1, reads)),
        });
      }
  } finally {
    publisher.disconnect();
    subscriber.disconnect();
  }
  return rows;
}

/** A long answer: the Arabic reply four times, about 2,800 characters, where per-delta costs show. */
const LONG = Array.from({ length: 4 }, () => STREAM_REPLIES.arabic).join("\n\n");

/** What the Studio's two streams receive for one reply on one path, with times from the request. */
async function frames() {
  const out: Record<
    string,
    { text: string; bridge: { atMs: number; frame: string }[]; agent: { atMs: number; frame: string }[] }
  > = {};
  const replies = { arabic: STREAM_REPLIES.arabic, english: STREAM_REPLIES.english, long: LONG };
  // The model starts writing 600 ms after the message is sent (queue, prompt, first token).
  const START = 600;
  for (const [lang, text] of Object.entries(replies))
    for (const path of ["agent-before", "agent-after", "autonomy"] as const) {
      const chunks = modelStream(text, { cadence: "clumpy" }).map((c) => ({ ...c, atMs: c.atMs + START }));
      const publishes = await workerPublishes(path, chunks);
      const bridge = publishes.flatMap((p) => {
        const delta = p.channel.startsWith("conversation-deltas:") ? parseDeltaMessage(p.message) : undefined;
        return delta
          ? [{ atMs: p.atMs, frame: sseFrame("message.delta", toDeltaEvent(delta, ENVELOPE, new Date(0))) }]
          : [];
      });
      const agent = publishes.flatMap((p) =>
        p.channel.startsWith("agent-events:") ? [{ atMs: p.atMs, frame: `event: agent\ndata: ${p.message}\n\n` }] : [],
      );
      // The finished message follows through the outbox: committed, then the API's wake-up.
      const end = (chunks.at(-1) as TimedChunk).atMs + 120;
      const base = { apiVersion: API_VERSION, createdAt: new Date(0).toISOString(), ...ENVELOPE, turnId: TURN };
      const messageId = newId("msg");
      bridge.push({
        atMs: end,
        frame: sseFrame("message.created", {
          ...base,
          id: newId("evt"),
          seq: 2,
          type: "message.created",
          data: {
            message: {
              id: messageId,
              conversationId: CONV,
              seq: 2,
              direction: "out",
              payload: { type: "text", text, format: "markdown" },
              citations: [],
              turnId: TURN,
              createdAt: new Date(0).toISOString(),
            },
          },
        }),
      });
      bridge.push({
        atMs: end + 30,
        frame: sseFrame("turn.completed", {
          ...base,
          id: newId("evt"),
          seq: 3,
          type: "turn.completed",
          data: { status: "completed", messageCount: 1, durationMs: end + 30 },
        }),
      });
      out[`${path}:${lang}`] = { text, bridge, agent };
    }
  return out;
}

function table(rows: Record<string, unknown>[]) {
  const keys = [...new Set(rows.flatMap((r) => Object.keys(r)))];
  const line = (cells: unknown[]) => `| ${cells.map((c) => (c === undefined ? "" : String(c))).join(" | ")} |`;
  return [line(keys), line(keys.map(() => "---")), ...rows.map((r) => line(keys.map((k) => r[k])))].join("\n");
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const mode = args.find((a) => !a.startsWith("--")) ?? "worker";
  const rows = mode === "frames" ? await frames() : mode === "redis" ? await redis() : await worker();
  if (Array.isArray(rows)) process.stdout.write(`${table(rows)}\n`);
  const json = args.indexOf("--json");
  if (json !== -1 && args[json + 1]) {
    const { writeFileSync } = await import("node:fs");
    writeFileSync(args[json + 1] as string, `${JSON.stringify(rows, null, 2)}\n`);
  }
}
