import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import type { DemoConfig } from "../src/server/config";
import { demoConfig } from "../src/server/config";
import { createLimiter } from "../src/server/limiter";
import { createDemoServer, SECURITY_HEADERS } from "../src/server/server";

/** ADR-061: the demo page is reachable only under its secret path and passes messages to the Bridge. */

const TOKEN = "t0k3n_abcdefghijklmnopqrstuvwxyz";
const config: DemoConfig = {
  apiUrl: "http://bridge.test",
  bridgeKey: "wk_bridge_secret",
  pathToken: TOKEN,
  title: "ماجد <إنجوسوفت>",
  host: "127.0.0.1",
  port: 0,
  perMinute: 2,
  perDay: 100,
};

const ids = { conversationId: "demo_aaaaaaaaaaaaaaaaaaaa", userId: "demo_bbbbbbbbbbbbbbbbbbbb" };
const sse = 'event: message.created\ndata: {"id":"evt_1"}\n\nevent: turn.completed\ndata: {"id":"evt_2"}\n\n';

function staticDir() {
  const dir = mkdtempSync(join(tmpdir(), "demo-"));
  mkdirSync(join(dir, "assets"));
  writeFileSync(join(dir, "index.html"), "<title>%DEMO_TITLE%</title>");
  writeFileSync(join(dir, "assets", "app.js"), "console.log(1)");
  return dir;
}

let close: (() => void) | undefined;
afterEach(() => close?.());

async function start(upstream?: (url: string, init: RequestInit) => Response) {
  const calls: { url: string; init: RequestInit }[] = [];
  const server = createDemoServer({
    config,
    limiter: createLimiter({ perMinute: config.perMinute, perDay: config.perDay, now: () => 0 }),
    staticDir: staticDir(),
    fetch: (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return upstream ? upstream(url, init) : new Response(sse, { headers: { "content-type": "text/event-stream" } });
    }) as typeof fetch,
    log: () => {},
    sleep: async () => {},
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  close = () => server.close();
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const post = (body: unknown, path = `/try/${TOKEN}/api/messages`) =>
    fetch(`${base}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  return { base, calls, post };
}

describe("the secret path", () => {
  test("a wrong or missing token is a bare 404, for the page and for the API", async () => {
    const { base, post, calls } = await start();
    for (const path of ["/", "/try", "/try/wrong_token_wrong_token_wrong", `/try/${TOKEN}x/`]) {
      const res = await fetch(`${base}${path}`);
      expect(res.status).toBe(404);
      expect(await res.text()).toBe("");
    }
    expect(
      (await post({ ...ids, message: { type: "text", text: "hi" } }, "/try/nope_nope_nope_nope_nope_nope/api/messages"))
        .status,
    ).toBe(404);
    expect(calls).toHaveLength(0);
  });

  test("the page is served with the title escaped and never indexed or framed", async () => {
    const { base } = await start();
    const redirect = await fetch(`${base}/try/${TOKEN}`, { redirect: "manual" });
    expect(redirect.status).toBe(308);
    expect(redirect.headers.get("location")).toBe(`/try/${TOKEN}/`);
    const page = await fetch(`${base}/try/${TOKEN}/`);
    expect(await page.text()).toBe("<title>ماجد &#60;إنجوسوفت&#62;</title>");
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) expect(page.headers.get(name)).toBe(value);
    expect((await fetch(`${base}/try/${TOKEN}/assets/app.js`)).headers.get("content-type")).toContain("javascript");
    // Browsers and URL parsers resolve "/../" before the request; an encoded slash must not escape assets/.
    expect((await fetch(`${base}/try/${TOKEN}/assets/..%2f..%2fpackage.json`)).status).toBe(404);
    expect(await (await fetch(`${base}/robots.txt`)).text()).toContain("Disallow: /");
  });
});

describe("messages", () => {
  test("a message goes to the Bridge with the server's key, and the turn's events stream back", async () => {
    const { post, calls } = await start();
    const res = await post({ ...ids, message: { type: "text", text: "بكام كورس البريمافيرا؟" } });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    expect(await res.text()).toBe(sse);
    const call = calls[0];
    expect(call?.url).toBe(`http://bridge.test/v1/bridge/conversations/${ids.conversationId}/messages`);
    const headers = call?.init.headers as Record<string, string>;
    expect(headers["authorization"]).toBe("Bearer wk_bridge_secret");
    expect(headers["accept"]).toBe("text/event-stream");
    expect(headers["idempotency-key"]).toMatch(/^[0-9a-f-]{36}$/);
    expect(JSON.parse(String(call?.init.body))).toEqual({
      userId: ids.userId,
      user: { locale: "ar" },
      message: { type: "text", text: "بكام كورس البريمافيرا؟" },
    });
  });

  test("Arabic split across two upstream reads passes through whole, unbuffered (ADR-091)", async () => {
    const frame = 'event: message.delta\ndata: {"id":"evt_1","data":{"text":"أهلاً بيك"}}\n\n';
    const bytes = new TextEncoder().encode(frame);
    // Cut inside the two bytes of an Arabic letter.
    const cut = new TextEncoder().encode(frame.slice(0, frame.indexOf("أ"))).length + 1;
    const { post } = await start(
      () =>
        new Response(
          new ReadableStream<Uint8Array>({
            start(controller) {
              controller.enqueue(bytes.slice(0, cut));
              controller.enqueue(bytes.slice(cut));
              controller.close();
            },
          }),
          { headers: { "content-type": "text/event-stream" } },
        ),
    );
    const res = await post({ ...ids, message: { type: "text", text: "أهلاً" } });
    expect(res.headers.get("cache-control")).toBe("no-store, no-transform");
    expect(res.headers.get("x-accel-buffering")).toBe("no");
    const body = await res.text();
    expect(body.startsWith(frame)).toBe(true);
    expect(body).not.toContain("\uFFFD");
  });

  test("the chosen mode goes as a user attribute, not as message text", async () => {
    const { post, calls } = await start();
    await post({ ...ids, mode: "customer", message: { type: "text", text: "عايز أتعلم Revit" } });
    expect(JSON.parse(String(calls[0]?.init.body))).toEqual({
      userId: ids.userId,
      user: { locale: "ar", attributes: { mode: "customer" } },
      message: { type: "text", text: "عايز أتعلم Revit" },
    });
  });

  test("a picked button goes as a postback", async () => {
    const { post, calls } = await start();
    await post({ ...ids, message: { type: "postback", value: "SA", label: "السعودية" } });
    expect(JSON.parse(String(calls[0]?.init.body)).message).toEqual({
      type: "postback",
      value: "SA",
      label: "السعودية",
    });
  });

  test.each([
    { ...ids, conversationId: "conv_123" },
    { ...ids, message: { type: "text", text: "   " } },
    { ...ids, message: { type: "text", text: "ا".repeat(4_001) } },
    { ...ids, message: { type: "image", url: "https://x.test/a.png" } },
    { ...ids, message: { type: "text", text: "hi" }, extra: true },
    { ...ids, mode: "superuser" },
  ])("an invalid body never reaches the Bridge: %j", async (body) => {
    const { post, calls } = await start();
    const res = await post({ message: { type: "text", text: "hi" }, ...body });
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe("validation_failed");
    expect(calls).toHaveLength(0);
  });

  test("over the per-minute limit the visitor gets rate_limited", async () => {
    const { post } = await start();
    const body = { ...ids, message: { type: "text", text: "hi" } };
    expect((await post(body)).status).toBe(200);
    expect((await post(body)).status).toBe(200);
    const third = await post(body);
    expect(third.status).toBe(429);
    expect((await third.json()).code).toBe("rate_limited");
  });

  test("when the Bridge's hold runs out mid-turn, the rest of the turn is fetched and streamed once", async () => {
    // The Bridge ends an SSE hold after 55 s; a slow turn's reply lands after the stream closed.
    const typing = { id: "evt_t", type: "typing", turnId: "turn_1", ephemeral: true, data: { state: "on" } };
    const created = { id: "evt_m", type: "message.created", turnId: "turn_1", data: {} };
    const completed = { id: "evt_c", type: "turn.completed", turnId: "turn_1", data: {} };
    const polls = [
      { turnId: "turn_1", status: "running", messages: [], events: [] },
      { turnId: "turn_1", status: "completed", messages: [], events: [created, completed] },
    ];
    const { post, calls } = await start((url) => {
      if (url.endsWith("/messages")) {
        return new Response(`event: typing\ndata: ${JSON.stringify(typing)}\n\n`, {
          headers: { "content-type": "text/event-stream" },
        });
      }
      return Response.json(polls.shift() ?? { ...completed, status: "completed", events: [] });
    });
    const res = await post({ ...ids, message: { type: "text", text: "hi" } });
    const text = await res.text();
    expect(text.match(/"evt_m"/g)).toHaveLength(1);
    expect(text).toContain("event: turn.completed");
    const followUps = calls.slice(1);
    expect(followUps.map((c) => c.url)).toEqual([
      "http://bridge.test/v1/bridge/turns/turn_1",
      "http://bridge.test/v1/bridge/turns/turn_1",
    ]);
    const headers = (followUps[0]?.init.headers ?? {}) as Record<string, string>;
    expect(headers["authorization"]).toBe("Bearer wk_bridge_secret");
  });

  test("a turn the Bridge streamed to the end is not fetched again", async () => {
    const { post, calls } = await start();
    await (await post({ ...ids, message: { type: "text", text: "hi" } })).text();
    expect(calls).toHaveLength(1);
  });

  test("the Bridge's problem passes through without the key", async () => {
    const problem = { code: "quota_exceeded", title: "Quota reached", status: 429 };
    const { post } = await start(
      () =>
        new Response(JSON.stringify(problem), { status: 429, headers: { "content-type": "application/problem+json" } }),
    );
    const res = await post({ ...ids, message: { type: "text", text: "hi" } });
    expect(res.status).toBe(429);
    const text = await res.text();
    expect(JSON.parse(text)).toEqual(problem);
    expect(text).not.toContain("wk_bridge");
  });
});

describe("configuration", () => {
  test("names the variable that is wrong", () => {
    const env = { DEMO_API_URL: "http://api.test", DEMO_BRIDGE_KEY: "wk_bridge_x", DEMO_PATH_TOKEN: "short" };
    expect(() => demoConfig(env)).toThrow(/DEMO_PATH_TOKEN/);
    expect(() => demoConfig({ ...env, DEMO_PATH_TOKEN: TOKEN, DEMO_BRIDGE_KEY: "sk_live" })).toThrow(/DEMO_BRIDGE_KEY/);
    expect(demoConfig({ ...env, DEMO_PATH_TOKEN: TOKEN, DEMO_API_URL: "http://api.test/" }).apiUrl).toBe(
      "http://api.test",
    );
  });

  test("the limiter forgets a minute once it is over", () => {
    let t = 0;
    const limiter = createLimiter({ perMinute: 1, perDay: 2, now: () => t });
    expect(limiter.take("a")).toBe(true);
    expect(limiter.take("a")).toBe(false);
    expect(limiter.take("b")).toBe(true);
    t = 60_000;
    expect(limiter.take("a")).toBe(true);
    t = 120_000;
    expect(limiter.take("a")).toBe(false);
  });
});

/**
 * A phone that drops the stream (the visitor switched apps, the network changed) used to show
 * "try again" while the bot was still answering. The page now asks for the same turn and keeps going.
 * It may read only turns of its own conversation.
 */
describe("following a turn after the stream dropped", () => {
  const TURN = "turn_01m8mw0yct4sn94dagtgeh3pr2";
  const event = (externalId: string, type = "message.created") => ({
    id: `evt_${Math.random().toString(36).slice(2)}`,
    type,
    conversation: { id: "conv_01m8mw0yct4sn94dagtgeh3pr2", externalId },
  });
  const turn = (events: unknown[], status = "completed") =>
    new Response(JSON.stringify({ turnId: TURN, conversationId: "conv_x", status, messages: [], events }), {
      headers: { "content-type": "application/json" },
    });
  const get = (base: string, turnId: string, conversation: string, token = TOKEN) =>
    fetch(`${base}/try/${token}/api/turns/${turnId}?conversation=${conversation}`);

  test("the visitor's own turn comes back with its status and events, read with the server's key", async () => {
    const { base, calls } = await start(() => turn([event(ids.conversationId)]));
    const res = await get(base, TURN, ids.conversationId);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { status: string; events: unknown[] };
    expect(body.status).toBe("completed");
    expect(body.events).toHaveLength(1);
    expect(calls[0]?.url).toBe(`http://bridge.test/v1/bridge/turns/${TURN}`);
    expect(((calls[0]?.init.headers ?? {}) as Record<string, string>)["authorization"]).toBe("Bearer wk_bridge_secret");
  });

  test("another conversation's turn is a bare 404, even when its id is known", async () => {
    const { base } = await start(() => turn([event("demo_someoneelseeeeeeeeeeee")]));
    const res = await get(base, TURN, ids.conversationId);
    expect(res.status).toBe(404);
    expect(await res.text()).toBe("");
  });

  test("a running turn with nothing stored yet says only that it is running", async () => {
    const { base } = await start(() => turn([], "running"));
    expect(await (await get(base, TURN, ids.conversationId)).json()).toEqual({ status: "running", events: [] });
  });

  test("malformed ids never reach the Bridge", async () => {
    const { base, calls } = await start(() => turn([]));
    for (const [t, c] of [
      ["turn_nope", ids.conversationId],
      [TURN, "conv_not_a_demo_id"],
      ["../conversations", ids.conversationId],
    ] as const)
      expect((await get(base, t, c)).status).toBe(404);
    expect((await get(base, TURN, ids.conversationId, "wrong_token_wrong_token_wrong")).status).toBe(404);
    expect(calls).toHaveLength(0);
  });
});
