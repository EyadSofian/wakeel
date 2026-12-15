import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, test } from "vitest";
import { AdapterConfig } from "../src/config";
import type { HttpCall } from "../src/http";
import { createAdapterServer } from "../src/server";
import { memoryStore } from "../src/store";
import { signBody } from "../src/verify";

/**
 * ADR-110 §1: a router pair speaks the protocol chatwoot-actions already speaks to Botpress. Inbound
 * is its Botpress-webhook body on `/router/<pair>/messages`; outbound goes to its `/botpress/response`
 * and `/botpress-cloud`. In-process fakes, fixed clock; every value is synthetic.
 */

const SECRET = "whsec_router_secret";
const NOW = Date.parse("2026-12-15T12:00:00Z");
const ROUTER_ID = "fahd-router-pair-0001";
const AGENT_BOT_ID = "majed-test-pair-0001";
const ROUTER = "https://chatwoot-actions.example.test";

const routerPair = {
  kind: "router",
  id: ROUTER_ID,
  routerBaseUrl: `${ROUTER}/`,
  routerSecret: "router-secret-canary",
  bridgeBaseUrl: "https://wakeel.example.test",
  bridgeKey: "wk_bridge_router",
  bridgeSigningSecrets: [SECRET],
  chatwootBaseUrl: "https://chat.example.test",
  chatwootAccountId: 2,
  chatwootToken: "cw-token-canary",
};
const agentBotPair = {
  id: AGENT_BOT_ID,
  chatwootBaseUrl: "https://chat.example.test/",
  chatwootAccountId: 2,
  chatwootToken: "cw-token-canary",
  bridgeBaseUrl: "https://wakeel.example.test",
  bridgeKey: "wk_bridge_canary",
  bridgeSigningSecrets: [SECRET],
};

type Call = Parameters<HttpCall>[0];
const servers: { close(): void }[] = [];
afterEach(() => {
  for (const s of servers.splice(0)) s.close();
});

async function start(opts: { status?: (call: Call) => number; hold?: Promise<void> } = {}) {
  const calls: Call[] = [];
  const pending: Promise<void>[] = [];
  const logs: string[] = [];
  const http: HttpCall = async (call) => {
    calls.push(call);
    if (opts.hold && call.url.includes("/v1/bridge/")) await opts.hold;
    return { status: opts.status?.(call) ?? 200, body: {} };
  };
  const server = createAdapterServer({
    config: AdapterConfig.parse({ pairs: [routerPair, agentBotPair] }),
    store: memoryStore(() => NOW),
    http,
    now: () => NOW,
    sleep: async () => {},
    log: (level, msg, data) => logs.push(`${level} ${msg} ${JSON.stringify(data ?? {})}`),
    defer: (w) => pending.push(w),
  });
  servers.push(server);
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const settle = async () => {
    await Promise.all(pending.splice(0));
  };
  const router = (body: unknown, pair = ROUTER_ID) =>
    fetch(`${base}/router/${pair}/messages`, {
      method: "POST",
      // chatwoot-actions sends Fahd's Botpress PAT; the adapter ignores it.
      headers: { authorization: "Bearer bp_pat_canary", "content-type": "application/json" },
      body: typeof body === "string" ? body : JSON.stringify(body),
    });
  const bridge = async (event: unknown, pair = ROUTER_ID) => {
    const raw = Buffer.from(JSON.stringify(event));
    const res = await fetch(`${base}/bridge/${pair}/webhook`, {
      method: "POST",
      body: raw,
      headers: { "x-wakeel-signature": signBody(raw, SECRET, NOW / 1000) },
    });
    return res.status;
  };
  return { calls, logs, settle, router, bridge, base };
}

/** The body chatwoot-actions' postToBot sends today (src/botpressBridge.js). */
const forwarded = (over: Record<string, unknown> = {}) => {
  const context = {
    chatwootConvId: "4821",
    chatwootConversationId: 4821,
    chatwootUserId: "77",
    senderName: "مهندسة مي",
    senderPhone: "+201000000001",
    conversationStatus: "pending",
    assigneeId: null,
    labels: ["needs-bot"],
    inboxId: "18",
    shouldResetContext: true,
    resolvedReentry: true,
    isResolvedReentry: true,
    isVoiceNote: false,
    voiceTranscribed: false,
  };
  return {
    userId: "chatwoot-user-77",
    messageId: "msg-9001",
    conversationId: "chatwoot-conv-4821",
    type: "text",
    text: "عايز أعرف موعد كورس Revit 👍",
    payload: { type: "text", text: "عايز أعرف موعد كورس Revit 👍", ...context, metadata: context },
    metadata: context,
    ...context,
    ...over,
  };
};

const envelope = (type: string, data: unknown, id = "evt_01m7gxdey4gehxa8njzgyc22e0", ext = "chatwoot-conv-4821") => ({
  id,
  apiVersion: "2026-11-01",
  createdAt: "2026-12-15T12:00:00.000Z",
  connectionId: "conn_01m7aaaaaaaaaaaaaaaaaaaaaa",
  botId: "bot_01m7aaaaaaaaaaaaaaaaaaaaaa",
  conversation: { id: "conv_01m7aaaaaaaaaaaaaaaaaaaaaa", externalId: ext },
  user: { id: "eu_01m7gxdey5zyx83d1jz8s3w3yz", externalId: "chatwoot-user-77" },
  seq: 3,
  ephemeral: false,
  type,
  data,
});
const botMessage = (payload: unknown, id?: string) =>
  envelope(
    "message.created",
    {
      message: {
        id: "msg_01m7gxdey6aaaaaaaaaaaaaaaa",
        conversationId: "conv_01m7aaaaaaaaaaaaaaaaaaaaaa",
        seq: 3,
        direction: "out",
        payload,
        citations: [],
        turnId: "turn_01m7gxdey6aaaaaaaaaaaaaaaa",
        createdAt: "2026-12-15T12:00:00.000Z",
      },
    },
    id,
  );

describe("router pair config", () => {
  test("a pair without kind is an agent-bot pair, so existing ADAPTER_PAIRS keep working", () => {
    const config = AdapterConfig.parse({ pairs: [agentBotPair, routerPair] });
    expect(config.pairs.map((p) => p.kind)).toEqual(["agent_bot", "router"]);
    expect(config.pairs[1]).toMatchObject({ routerBaseUrl: ROUTER });
  });

  test("a router pair needs its router address, secret and Bridge credentials", () => {
    const { routerSecret: _s, ...noSecret } = routerPair;
    expect(AdapterConfig.safeParse({ pairs: [noSecret] }).success).toBe(false);
    expect(AdapterConfig.safeParse({ pairs: [{ ...routerPair, routerBaseUrl: "not a url" }] }).success).toBe(false);
    expect(AdapterConfig.safeParse({ pairs: [{ ...routerPair, kind: "botpress" }] }).success).toBe(false);
  });
});

describe("chatwoot-actions → platform", () => {
  test("a forwarded message reaches the Bridge with the mapped ids, user and idempotency key", async () => {
    const a = await start();
    const res = await a.router(forwarded());
    expect(res.status).toBe(202);
    await a.settle();

    expect(a.calls).toHaveLength(1);
    const call = a.calls[0] as Call;
    expect(call.method).toBe("POST");
    expect(call.url).toBe("https://wakeel.example.test/v1/bridge/conversations/chatwoot-conv-4821/messages");
    expect(call.headers).toMatchObject({ authorization: "Bearer wk_bridge_router", "idempotency-key": "cw-msg-9001" });
    expect(JSON.stringify(call.headers)).not.toContain("bp_pat_canary");
    expect(call.body).toEqual({
      userId: "chatwoot-user-77",
      user: {
        name: "مهندسة مي",
        phone: "+201000000001",
        attributes: {
          chatwootConversationId: 4821,
          chatwootUserId: "77",
          inboxId: "18",
          isVoiceNote: false,
          voiceTranscribed: false,
        },
      },
      message: { type: "text", text: "عايز أعرف موعد كورس Revit 👍", format: "plain" },
      externalMessageId: "cw-msg-9001",
    });
  });

  test("answers 202 before the Bridge call ends", async () => {
    let release = () => {};
    const hold = new Promise<void>((r) => {
      release = r;
    });
    const a = await start({ hold });
    const res = await a.router(forwarded());
    expect(res.status).toBe(202);
    expect(a.calls).toHaveLength(1);
    release();
    await a.settle();
  });

  test("a transcribed voice note says so in the attributes; fields missing from the body are left out", async () => {
    const a = await start();
    await a.router(
      forwarded({ isVoiceNote: true, voiceTranscribed: true, senderName: "", senderPhone: "", metadata: undefined }),
    );
    await a.settle();
    const body = a.calls[0]?.body as { user: Record<string, unknown> };
    expect(body.user).not.toHaveProperty("name");
    expect(body.user).not.toHaveProperty("phone");
    expect(body.user["attributes"]).toMatchObject({ isVoiceNote: true, voiceTranscribed: true });
  });

  test("a body that is not JSON, or has no conversation or text, is refused without a Bridge call", async () => {
    const a = await start();
    expect((await a.router("{not json")).status).toBe(400);
    expect((await a.router(forwarded({ conversationId: "4821" }))).status).toBe(400);
    expect((await a.router(forwarded({ text: "  ", payload: {} }))).status).toBe(400);
    await a.settle();
    expect(a.calls).toHaveLength(0);
  });

  test("an unknown pair id is 404, and an agent-bot pair has no router route", async () => {
    const a = await start();
    expect((await a.router(forwarded(), "no-such-pair-00000001")).status).toBe(404);
    expect((await a.router(forwarded(), AGENT_BOT_ID)).status).toBe(404);
    const chatwoot = await fetch(`${a.base}/chatwoot/${ROUTER_ID}/webhook`, { method: "POST", body: "{}" });
    expect(chatwoot.status).toBe(404);
    expect((await fetch(`${a.base}/router/${ROUTER_ID}/messages`)).status).toBe(405);
  });

  test("when the platform keeps failing the failure is logged with a code and nothing reaches the customer", async () => {
    const a = await start({ status: () => 503 });
    expect((await a.router(forwarded())).status).toBe(202);
    await a.settle();
    expect(a.calls.every((c) => c.url.includes("/v1/bridge/"))).toBe(true);
    expect(a.logs.some((l) => l.startsWith("error") && l.includes("router_bridge_failed"))).toBe(true);
  });
});

describe("platform → chatwoot-actions", () => {
  test("a text reply reaches /botpress/response with the secret header and the chatwoot-conv id", async () => {
    const a = await start();
    expect(await a.bridge(botMessage({ type: "text", text: "كورس Revit يبدأ ١٠ يناير 👍", format: "markdown" }))).toBe(
      204,
    );
    expect(a.calls).toEqual([
      {
        method: "POST",
        url: `${ROUTER}/botpress/response`,
        headers: { "x-botpress-secret": "router-secret-canary" },
        body: { conversationId: "chatwoot-conv-4821", text: "كورس Revit يبدأ ١٠ يناير 👍" },
        timeoutMs: 15_000,
      },
    ]);
  });

  test("cards and choices are sent as their text and links", async () => {
    const a = await start();
    await a.bridge(
      botMessage(
        {
          type: "carousel",
          items: [
            {
              title: "Revit",
              subtitle: "٤٠ ساعة",
              actions: [{ type: "url", label: "Open", value: "https://engosoft.example.test/revit" }],
            },
            { title: "HVAC", actions: [{ type: "url", label: "Open", value: "https://engosoft.example.test/hvac" }] },
          ],
        },
        "evt_01m7gxdey4gehxa8njzgyc22e1",
      ),
    );
    await a.bridge(
      botMessage(
        {
          type: "choice",
          text: "تحب تعرف إيه؟",
          options: [
            { label: "المواعيد", value: "dates" },
            { label: "السعر", value: "price" },
          ],
        },
        "evt_01m7gxdey4gehxa8njzgyc22e2",
      ),
    );
    expect(a.calls.map((c) => (c.body as { text: string }).text)).toEqual([
      "Revit\n٤٠ ساعة\nhttps://engosoft.example.test/revit\n\nHVAC\nhttps://engosoft.example.test/hvac",
      "تحب تعرف إيه؟\n\n1. المواعيد\n2. السعر",
    ]);
  });

  test("a non-2xx answer from the router gives 502 so the Bridge retries, and the retry is sent", async () => {
    let fail = true;
    const a = await start({ status: () => (fail ? 503 : 200) });
    const event = botMessage({ type: "text", text: "تمام", format: "markdown" });
    expect(await a.bridge(event)).toBe(502);
    fail = false;
    expect(await a.bridge(event)).toBe(204);
    expect(a.calls).toHaveLength(2);
  });

  test("a reply chatwoot-actions skips with 200 (conversation resolved) is dropped, not retried", async () => {
    const a = await start({ status: () => 200 });
    expect(await a.bridge(botMessage({ type: "text", text: "تمام", format: "markdown" }))).toBe(204);
    // A redelivery of the same event is acknowledged without a second post.
    expect(await a.bridge(botMessage({ type: "text", text: "تمام", format: "markdown" }))).toBe(200);
    expect(a.calls).toHaveLength(1);
  });

  test("handoff.requested reaches /botpress-cloud with the summary", async () => {
    const a = await start();
    await a.bridge(
      envelope("handoff.requested", {
        reason: "Wants a person",
        summary: "مي عايزة تكلم حد بخصوص فاتورة كورس Revit.",
        variables: {},
      }),
    );
    expect(a.calls).toEqual([
      {
        method: "POST",
        url: `${ROUTER}/botpress-cloud`,
        headers: { "x-botpress-secret": "router-secret-canary" },
        body: {
          conversationId: "chatwoot-conv-4821",
          summary: "مي عايزة تكلم حد بخصوص فاتورة كورس Revit.",
          resolvedReentry: true,
          source: "wakeelk",
        },
        timeoutMs: 15_000,
      },
    ]);
  });

  test("a non-retryable error hands over to operations in Arabic; a retryable one sends nothing", async () => {
    const a = await start();
    await a.bridge(
      envelope(
        "error",
        { code: "turn_failed", message: "The agent could not answer", retryable: true },
        "evt_01m7gxdey4gehxa8njzgyc22e3",
      ),
    );
    expect(a.calls).toHaveLength(0);
    await a.bridge(
      envelope(
        "error",
        { code: "turn_failed", message: "The agent could not answer", retryable: false },
        "evt_01m7gxdey4gehxa8njzgyc22e4",
      ),
    );
    expect(a.calls[0]).toMatchObject({
      url: `${ROUTER}/botpress-cloud`,
      body: {
        conversationId: "chatwoot-conv-4821",
        summary: "تعذر على المساعد الرد على العميل، يرجى المتابعة.",
        department: "operations",
        resolvedReentry: true,
        source: "wakeelk",
      },
    });
  });

  test("typing, turn.completed and other conversations' events send nothing", async () => {
    const a = await start();
    expect(await a.bridge(envelope("typing", { state: "on" }, "evt_01m7gxdey4gehxa8njzgyc22e5"))).toBe(204);
    expect(
      await a.bridge(
        envelope(
          "turn.completed",
          { turnId: "turn_01m7gxdey6aaaaaaaaaaaaaaaa", status: "completed" },
          "evt_01m7gxdey4gehxa8njzgyc22e6",
        ),
      ),
    ).toBe(204);
    const foreign = botMessage({ type: "text", text: "x", format: "plain" }, "evt_01m7gxdey4gehxa8njzgyc22e7");
    expect(await a.bridge({ ...foreign, conversation: { ...foreign.conversation, externalId: "cw-2-900" } })).toBe(204);
    expect(a.calls).toHaveLength(0);
  });

  test("a wrong signature is refused, and the router secret never reaches a log", async () => {
    const a = await start({ status: () => 500 });
    const raw = Buffer.from(JSON.stringify(botMessage({ type: "text", text: "x", format: "plain" })));
    const res = await fetch(`${a.base}/bridge/${ROUTER_ID}/webhook`, {
      method: "POST",
      body: raw,
      headers: { "x-wakeel-signature": signBody(raw, "whsec_wrong", NOW / 1000) },
    });
    expect(res.status).toBe(401);
    await a.bridge(botMessage({ type: "text", text: "x", format: "plain" }));
    expect(a.logs.join("\n")).not.toContain("router-secret-canary");
  });
});
