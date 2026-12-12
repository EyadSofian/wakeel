import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, test } from "@playwright/test";
import { BOT, mockAgents, SHOTS_DIR, WS } from "./agents-fixtures";

/**
 * `pnpm studio:stream` (ADR-091): what a person sees while a reply streams into Build's test chat.
 *
 * Replays the frames `pnpm stream:timing frames` wrote (the worker's real publishing of a timed model
 * stream, per path and reply) from a local server in real time, and samples the reply's visible text
 * on every animation frame. Reports, per reply: time to the first visible character, the gaps between
 * visible changes, how many characters each change adds, how long the text trails the stream at the
 * end, and dropped frames and long tasks. Measures; asserts nothing beyond the reply arriving.
 *
 * STREAM_FRAMES: the frames file. STREAM_LABEL: the result's name (before, after). STREAM_CPU: CPU
 * throttling (default 4, a mid-range laptop under load). STREAM_KEYS: comma-separated keys to run.
 * STREAM_VIDEO=1 records each run at full size. STREAM_PAGE=test runs on the Test page, whose chat
 * fills the screen (for recordings), instead of Build's test dock.
 */

interface Replay {
  text: string;
  bridge: { atMs: number; frame: string }[];
  agent: { atMs: number; frame: string }[];
}

const FILE = process.env["STREAM_FRAMES"] ?? "";
const LABEL = process.env["STREAM_LABEL"] ?? "run";
const CPU = Number(process.env["STREAM_CPU"] ?? 4);
const replays: Record<string, Replay> = FILE ? JSON.parse(readFileSync(FILE, "utf8")) : {};
const keys = (process.env["STREAM_KEYS"]?.split(",") ?? Object.keys(replays)).filter((k) => replays[k]);
const OUT = `${SHOTS_DIR}/stream-timing`;

const VIEWPORT = { width: 1440, height: 900 };
test.use({
  viewport: VIEWPORT,
  ...(process.env["STREAM_VIDEO"] ? { video: { mode: "on" as const, size: VIEWPORT } } : {}),
});
test.describe.configure({ mode: "serial" });

/** One local server per run: the test chat's POST stream and its live run events, on one clock. */
function replayServer(replay: Replay) {
  let t0: number | undefined;
  let events: ServerResponse | undefined;
  const timers: NodeJS.Timeout[] = [];
  const play = (res: ServerResponse, frames: { atMs: number; frame: string }[], end: boolean) => {
    const start = t0 as number;
    for (const f of frames)
      timers.push(setTimeout(() => res.write(f.frame), Math.max(0, start + f.atMs - performance.now())));
    if (end) {
      const last = frames.at(-1)?.atMs ?? 0;
      timers.push(setTimeout(() => res.end(), Math.max(0, start + last + 50 - performance.now())));
    }
  };
  const server: Server = createServer((req: IncomingMessage, res: ServerResponse) => {
    res.writeHead(200, { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-store" });
    res.flushHeaders();
    if (req.method === "GET") {
      res.write(": open\n\n");
      events = res;
      if (t0 !== undefined) play(res, replay.agent, false);
      return;
    }
    req.resume();
    t0 = performance.now();
    play(res, replay.bridge, true);
    if (events) play(events, replay.agent, false);
  });
  return {
    async start() {
      await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
      return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    },
    stop() {
      for (const t of timers) clearTimeout(t);
      server.closeAllConnections();
      server.close();
    },
  };
}

const pct = (xs: number[], p: number) => {
  if (xs.length === 0) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))] as number;
};
const r1 = (n: number) => Math.round(n * 10) / 10;

for (const key of keys) {
  test(`stream ${key}`, async ({ page }) => {
    test.setTimeout(120_000);
    const replay = replays[key] as Replay;
    const server = replayServer(replay);
    const origin = await server.start();
    try {
      await mockAgents(page, "default");
      await page.route("**/v1/**", async (route) => {
        const url = new URL(route.request().url());
        if (url.pathname.includes("/emulator/conversations/") && route.request().method() === "POST")
          return route.continue({ url: `${origin}/bridge` });
        if (/\/agent\/test\/[^/]+\/events$/.test(url.pathname)) return route.continue({ url: `${origin}/events` });
        return route.fallback();
      });
      await page.addInitScript(() => {
        const w = window as unknown as {
          __post?: number;
          __samples: [number, number][];
          __frames: number[];
          __long: [number, number][];
        };
        w.__samples = [];
        w.__frames = [];
        w.__long = [];
        const original = window.fetch.bind(window);
        window.fetch = (input, init) => {
          if (String(input instanceof Request ? input.url : input).includes("/emulator/conversations/"))
            w.__post = performance.now();
          return original(input, init);
        };
        new PerformanceObserver((list) => {
          for (const e of list.getEntries()) w.__long.push([e.startTime, e.duration]);
        }).observe({ type: "longtask", buffered: true });
        let last = performance.now();
        const tick = (t: number) => {
          if (w.__post !== undefined) {
            w.__frames.push(t - last);
            const log = document.querySelector('[role="log"]');
            let length = 0;
            // The newest bot message: a line with the agent's tile and a text bubble (the typing
            // indicator has the tile but no bubble). "…" is the empty bubble's placeholder.
            const lines = log ? Array.from(log.querySelectorAll(":scope > div")) : [];
            const bot = lines
              .reverse()
              .find((el) => el.querySelector(".wk-chat-avatar") && el.querySelector(".text-content"));
            const text = (bot?.querySelector(".text-content")?.textContent ?? "").trim();
            if (text !== "…") length = text.length;
            w.__samples.push([t - w.__post, length]);
          }
          last = t;
          requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      });

      await page.goto(`/w/${WS}/b/${BOT}${process.env["STREAM_PAGE"] === "test" ? "/test" : ""}`);
      await expect(page.getByRole("textbox", { name: "Message the agent" })).toBeVisible();
      const cdp = await page.context().newCDPSession(page);
      if (CPU > 1) await cdp.send("Emulation.setCPUThrottlingRate", { rate: CPU });
      await page.getByRole("textbox", { name: "Message the agent" }).fill("عايز أعرف تفاصيل كورس الـ PMP");
      await page.keyboard.press("Enter");
      const ends = replay.bridge.at(-1)?.atMs ?? 0;
      await page.waitForTimeout(ends + 1_500);
      await expect(page.getByText(/s · show this run/)).toBeVisible();
      await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });

      const data = await page.evaluate(() => {
        const w = window as unknown as {
          __samples: [number, number][];
          __frames: number[];
          __long: [number, number][];
          __post: number;
        };
        return {
          samples: w.__samples,
          frames: w.__frames,
          long: w.__long.map(([s, d]): [number, number] => [s - w.__post, d]),
        };
      });
      const changes: [number, number][] = [];
      let previous = 0;
      for (const [t, length] of data.samples) {
        if (length !== previous) changes.push([t, length - previous]);
        previous = length;
      }
      const shown = changes.filter(([, d]) => d > 0);
      const gaps = shown.slice(1).map(([t], i) => t - (shown[i] as [number, number])[0]);
      const firstSent = replay.bridge[0]?.atMs ?? 0;
      const created = replay.bridge.find((f) => f.frame.startsWith("event: message.created"))?.atMs ?? 0;
      const lastDelta = [...replay.bridge].reverse().find((f) => f.frame.startsWith("event: message.delta"))?.atMs ?? 0;
      const streaming = data.frames.slice(Math.floor((firstSent / 1000) * 60));
      const result = {
        key,
        label: LABEL,
        cpu: CPU,
        firstVisibleMs: r1((shown[0]?.[0] ?? 0) - firstSent),
        visibleChanges: shown.length,
        gapMedianMs: r1(pct(gaps, 50)),
        gapP95Ms: r1(pct(gaps, 95)),
        gapMaxMs: r1(Math.max(0, ...gaps)),
        charsPerChangeMedian: pct(
          shown.map(([, d]) => d),
          50,
        ),
        charsPerChangeMax: Math.max(0, ...shown.map(([, d]) => d)),
        endLagMs: r1((shown.at(-1)?.[0] ?? 0) - Math.max(lastDelta, created)),
        framesOver50ms: streaming.filter((f) => f > 50).length,
        worstFrameMs: r1(Math.max(0, ...streaming)),
        longTasks: data.long.length,
        longTaskMs: r1(data.long.reduce((a, [, d]) => a + d, 0)),
      };
      mkdirSync(OUT, { recursive: true });
      writeFileSync(
        `${OUT}/${LABEL}-${key.replace(":", "-")}.json`,
        `${JSON.stringify({ result, samples: data.samples }, null, 1)}\n`,
      );
      process.stdout.write(`${JSON.stringify(result)}\n`);
    } finally {
      server.stop();
    }
  });
}
