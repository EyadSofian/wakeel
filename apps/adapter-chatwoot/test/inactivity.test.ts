import type { AddressInfo } from "node:net";
import { RedisContainer, type StartedRedisContainer } from "@testcontainers/redis";
import { afterAll, afterEach, beforeAll, describe, expect, test } from "vitest";
import { AdapterConfig } from "../src/config";
import type { HttpCall } from "../src/http";
import { runInactivity } from "../src/inactivity";
import { createAdapterServer } from "../src/server";
import { memoryStore, redisStore, type Store } from "../src/store";
import { signBody } from "../src/verify";

/**
 * ADR-110 §2: after a bot reply on a router pair, a customer who stays silent for `minutes` gets the
 * conversation opened for a person with a private note, but only while the bot still owns it
 * (`needs-bot`) and it is not resolved. A customer message cancels the timer. Fake clock; Redis is
 * real for the restart test.
 */

const SECRET = "whsec_router_secret";
const START = Date.parse("2026-12-15T12:00:00Z");
const ROUTER_ID = "fahd-router-pair-0001";
const NOTE = "⏱️ **تنبيه:** انتهت مدة انتظار رد العميل. تم فتح المحادثة للمتابعة.";
const CW = "https://chat.example.test/api/v1/accounts/2/conversations";

const routerPair = (over: Record<string, unknown> = {}) => ({
  kind: "router",
  id: ROUTER_ID,
  routerBaseUrl: "https://chatwoot-actions.example.test",
  routerSecret: "router-secret-canary",
  bridgeBaseUrl: "https://wakeel.example.test",
  bridgeKey: "wk_bridge_router",
  bridgeSigningSecrets: [SECRET],
  chatwootBaseUrl: "https://chat.example.test",
  chatwootAccountId: 2,
  chatwootToken: "cw-token-canary",
  inactivity: { minutes: 4, note: NOTE, label: "needs-bot" },
  ...over,
});

type Call = Parameters<HttpCall>[0];
const servers: { close(): void }[] = [];
afterEach(() => {
  for (const s of servers.splice(0)) s.close();
});

interface Conversation {
  status: string;
  labels: string[];
}

async function start(
  opts: { store?: Store; pair?: Record<string, unknown>; conversation?: Conversation; chatwootStatus?: number } = {},
) {
  let now = START;
  const calls: Call[] = [];
  const pending: Promise<void>[] = [];
  const logs: string[] = [];
  const conversation = opts.conversation ?? { status: "pending", labels: ["needs-bot"] };
  const http: HttpCall = async (call) => {
    calls.push(call);
    if (call.url.startsWith(CW) && opts.chatwootStatus) return { status: opts.chatwootStatus, body: {} };
    if (call.method === "GET") return { status: 200, body: { id: 4821, ...conversation } };
    return { status: 200, body: {} };
  };
  const config = AdapterConfig.parse({ pairs: [routerPair(opts.pair)] });
  const store = opts.store ?? memoryStore(() => now);
  const log = (level: string, msg: string, data?: Record<string, unknown>) =>
    logs.push(`${level} ${msg} ${JSON.stringify(data ?? {})}`);
  const server = createAdapterServer({
    config,
    store,
    http,
    now: () => now,
    sleep: async () => {},
    log,
    defer: (w) => pending.push(w),
  });
  servers.push(server);
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const reply = async (id = "evt_01m7gxdey4gehxa8njzgyc22e0") => {
    const raw = Buffer.from(
      JSON.stringify({
        id,
        apiVersion: "2026-11-01",
        createdAt: "2026-12-15T12:00:00.000Z",
        connectionId: "conn_01m7aaaaaaaaaaaaaaaaaaaaaa",
        botId: "bot_01m7aaaaaaaaaaaaaaaaaaaaaa",
        conversation: { id: "conv_01m7aaaaaaaaaaaaaaaaaaaaaa", externalId: "chatwoot-conv-4821" },
        user: { id: "eu_01m7gxdey5zyx83d1jz8s3w3yz", externalId: "chatwoot-user-77" },
        seq: 3,
        ephemeral: false,
        type: "message.created",
        data: {
          message: {
            id: "msg_01m7gxdey6aaaaaaaaaaaaaaaa",
            conversationId: "conv_01m7aaaaaaaaaaaaaaaaaaaaaa",
            seq: 3,
            direction: "out",
            payload: { type: "text", text: "تحب تعرف موعد الكورس؟", format: "markdown" },
            citations: [],
            turnId: "turn_01m7gxdey6aaaaaaaaaaaaaaaa",
            createdAt: "2026-12-15T12:00:00.000Z",
          },
        },
      }),
    );
    const res = await fetch(`${base}/bridge/${ROUTER_ID}/webhook`, {
      method: "POST",
      body: raw,
      headers: { "x-wakeel-signature": signBody(raw, SECRET, now / 1000) },
    });
    return res.status;
  };
  const customer = async (messageId = "msg-9001") => {
    const res = await fetch(`${base}/router/${ROUTER_ID}/messages`, {
      method: "POST",
      body: JSON.stringify({
        userId: "chatwoot-user-77",
        messageId,
        conversationId: "chatwoot-conv-4821",
        text: "أيوه",
        chatwootConversationId: 4821,
      }),
    });
    await Promise.all(pending.splice(0));
    return res.status;
  };
  const poll = () => runInactivity({ config, store, http, now: () => now, log });
  const advance = (minutes: number) => {
    now += minutes * 60_000;
  };
  const chatwootCalls = () => calls.filter((c) => c.url.startsWith(CW));
  return { calls, logs, reply, customer, poll, advance, chatwootCalls };
}

describe("router pair config", () => {
  test("inactivity takes 1–60 minutes and needs the Chatwoot token it reads with", () => {
    const parse = (over: Record<string, unknown>) => AdapterConfig.safeParse({ pairs: [routerPair(over)] });
    expect(parse({}).success).toBe(true);
    expect(parse({ inactivity: { minutes: 0, note: NOTE } }).success).toBe(false);
    expect(parse({ inactivity: { minutes: 61, note: NOTE } }).success).toBe(false);
    expect(parse({ inactivity: { minutes: 4, note: "" } }).success).toBe(false);
    expect(parse({ chatwootToken: undefined }).success).toBe(false);
    const parsed = parse({ inactivity: { minutes: 4, note: NOTE } });
    expect(parsed.success && parsed.data.pairs[0]?.kind === "router" && parsed.data.pairs[0].inactivity?.label).toBe(
      "needs-bot",
    );
    // Without inactivity no Chatwoot fields are needed: replies and hand-overs go to the router.
    expect(
      parse({
        inactivity: undefined,
        chatwootBaseUrl: undefined,
        chatwootAccountId: undefined,
        chatwootToken: undefined,
      }).success,
    ).toBe(true);
  });
});

describe("the inactivity note", () => {
  test("fires once after the customer stays silent: a private note, then open", async () => {
    const a = await start();
    expect(await a.reply()).toBe(204);
    a.advance(3);
    await a.poll();
    expect(a.chatwootCalls()).toHaveLength(0);

    a.advance(1);
    await a.poll();
    expect(a.chatwootCalls()).toEqual([
      { method: "GET", url: `${CW}/4821`, headers: { api_access_token: "cw-token-canary" }, timeoutMs: 15_000 },
      expect.objectContaining({
        method: "POST",
        url: `${CW}/4821/messages`,
        body: { content: NOTE, message_type: "outgoing", private: true },
      }),
      expect.objectContaining({ method: "POST", url: `${CW}/4821/toggle_status`, body: { status: "open" } }),
    ]);

    a.advance(10);
    await a.poll();
    expect(a.chatwootCalls()).toHaveLength(3);
  });

  test("a later bot reply moves the timer, and a customer message cancels it", async () => {
    const a = await start();
    await a.reply();
    a.advance(3);
    await a.reply("evt_01m7gxdey4gehxa8njzgyc22e1");
    a.advance(2);
    await a.poll();
    expect(a.chatwootCalls()).toHaveLength(0);

    expect(await a.customer()).toBe(202);
    a.advance(10);
    await a.poll();
    expect(a.chatwootCalls()).toHaveLength(0);
  });

  test("posts nothing when the bot no longer owns the conversation", async () => {
    const handedOver = await start({ conversation: { status: "open", labels: ["sales"] } });
    await handedOver.reply();
    handedOver.advance(5);
    await handedOver.poll();
    expect(handedOver.chatwootCalls().map((c) => c.method)).toEqual(["GET"]);

    const resolved = await start({ conversation: { status: "resolved", labels: ["needs-bot"] } });
    await resolved.reply();
    resolved.advance(5);
    await resolved.poll();
    expect(resolved.chatwootCalls().map((c) => c.method)).toEqual(["GET"]);
  });

  test("a pair without inactivity sets no timer", async () => {
    const a = await start({ pair: { inactivity: undefined } });
    await a.reply();
    a.advance(60);
    await a.poll();
    expect(a.chatwootCalls()).toHaveLength(0);
  });

  test("a Chatwoot failure is logged with a code, and the token never reaches the log", async () => {
    const a = await start({ chatwootStatus: 500 });
    await a.reply();
    a.advance(5);
    await a.poll();
    expect(a.logs.some((l) => l.startsWith("error") && l.includes("router_inactivity_failed"))).toBe(true);
    expect(a.logs.join("\n")).not.toContain("cw-token-canary");
  });
});

describe("with Redis", () => {
  const REDIS_IMAGE = "redis:7.2.17-alpine@sha256:2f66de68111e64c3927859f158f8e666066dae2b97d9f82770a6f37a5aa1c335";
  let redis: StartedRedisContainer;
  beforeAll(async () => {
    redis = await new RedisContainer(REDIS_IMAGE).start();
  }, 120_000);
  afterAll(async () => {
    await redis?.stop();
  });

  test("the timer survives a restart, and two instances post the note once", async () => {
    const first = redisStore(redis.getConnectionUrl());
    const a = await start({ store: first });
    await a.reply();
    await first.close();

    // A new process: a fresh connection to the same Redis, and a second instance polling at once.
    const second = redisStore(redis.getConnectionUrl());
    const third = redisStore(redis.getConnectionUrl());
    const b = await start({ store: second });
    const c = await start({ store: third });
    b.advance(5);
    c.advance(5);
    await Promise.all([b.poll(), c.poll()]);
    const notes = [...b.chatwootCalls(), ...c.chatwootCalls()].filter((x) => x.url.endsWith("/messages"));
    expect(notes).toHaveLength(1);
    await second.close();
    await third.close();
  });
});
