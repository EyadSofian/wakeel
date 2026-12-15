import { randomBytes } from "node:crypto";
import { RedisContainer, type StartedRedisContainer } from "@testcontainers/redis";
import { generateKey } from "@wakeel/auth";
import { conversationDeltasChannel, deltaMessage } from "@wakeel/bridge";
import {
  Accepted,
  BridgeConversation,
  BridgeEvent,
  BridgeUser,
  type Message,
  newId,
  TurnResult,
} from "@wakeel/contracts";
import {
  archiveBot,
  createBot,
  createBridgeConnection,
  createDatabase,
  createWorkspace,
  type Database,
  insertApiKey,
  type Keyring,
  openEndUserCredential,
  restoreBot,
  revokeApiKey,
  sql,
} from "@wakeel/db";
import { type StartedTestDatabase, startTestDatabase, superuserQuery } from "@wakeel/db/testing";
import { createLogger } from "@wakeel/telemetry";
import { RTL_FIXTURES } from "@wakeel/testing";
import { Redis } from "ioredis";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { type App, buildApp } from "../src/app";
import { Signals } from "../src/routes/bridge/signals";
import { expectConforms, operation } from "./contract";
import { publishSeeded } from "./publish";
import { REDIS_IMAGE } from "./stack";
import { standInWorker } from "./stand-in-worker";

/**
 * Task 4.5 🔒: the Bridge API, inbound half, on real Postgres and Redis. Acceptance (build plan):
 * contract tests generated from the OpenAPI file for every operation built so far; a duplicate
 * `Idempotency-Key` returns the original response; `wait` returns the turn's messages; a key for
 * connection A cannot touch connection B.
 *
 * Turns are run by a small stand-in worker built from the same repository calls the real worker
 * (apps/worker, task 4.4) makes: apps never import each other, and 4.4's own tests cover the worker.
 */

let pg: StartedTestDatabase;
let redisContainer: StartedRedisContainer;
let db: Database;
let app: App;
let publisher: Redis;
let subscriber: Redis;
/** Conversation ids the API enqueued, in order. */
const jobs: string[] = [];
/** When true, an enqueued conversation is processed by the stand-in worker at once. */
let autoWork = false;
let sleeps: number[] = [];
/** One turn for each unprocessed event, the way apps/worker commits it (stand-in-worker.ts). */
let work: (conversationId: string) => Promise<void>;
/** Runs before the stand-in worker picks up an enqueued conversation (the worker's model writing). */
let beforeWork: ((conversationId: string) => Promise<void>) | undefined;

const KEYRING: Keyring = { current: { version: 1, key: new Uint8Array(randomBytes(32)) } };

const BUILT = ["sendMessage", "sendEvent", "updateUser", "getConversation", "listMessages", "getTurn"] as const;

beforeAll(async () => {
  [pg, redisContainer] = await Promise.all([startTestDatabase(), new RedisContainer(REDIS_IMAGE).start()]);
  db = createDatabase({ url: pg.urls.rw, maxConnections: 8 });
  publisher = new Redis(redisContainer.getConnectionUrl());
  subscriber = new Redis(redisContainer.getConnectionUrl());
  work = standInWorker(db, publisher);
  app = buildApp({
    role: "bridge",
    logger: createLogger({ service: "api", level: (process.env["TEST_LOG"] as "error" | undefined) ?? "silent" }),
    bridge: {
      db,
      signals: new Signals(subscriber),
      enqueueTurn: async (conversationId) => {
        jobs.push(conversationId);
        if (autoWork)
          setImmediate(() => void (beforeWork?.(conversationId) ?? Promise.resolve()).then(() => work(conversationId)));
      },
      // With the stand-in worker on, only the turn-done signal may end a wait: a sleep that never
      // ends makes a lost signal fail the test. With it off, the wait times out at once.
      sleep: (ms) => {
        sleeps.push(ms);
        return autoWork ? new Promise<void>(() => {}) : Promise.resolve();
      },
      // Webhook delivery and the connection test are covered in bridge-operations.test.ts.
      enqueueWebhook: async () => undefined,
      sender: { send: async () => ({ kind: "refused", code: "fetch_failed" }) },
      keyring: KEYRING,
    },
  });
  await app.ready();
});

afterAll(async () => {
  await app?.close();
  await Promise.allSettled([db?.close(), publisher?.quit(), subscriber?.quit()]);
  await Promise.allSettled([pg?.stop(), redisContainer?.stop()]);
});

beforeEach(() => {
  autoWork = false;
  beforeWork = undefined;
  jobs.length = 0;
  sleeps = [];
});

/** A workspace with a bot and two connections, each with its own bridge key. */
async function tenant() {
  const userId = newId("usr");
  await superuserQuery(pg.urls, "insert into users (id, email, name) values ($1, $2, 'Builder')", [
    userId,
    `${userId}@example.test`,
  ]);
  const { workspace } = await createWorkspace(db, {
    name: "Bridge",
    slug: `b-${randomBytes(4).toString("hex")}`,
    ownerUserId: userId,
  });
  const ws = workspace.id;
  const bot = await db.withWorkspace(ws, (tx) => createBot(tx, { name: "النور", slug: "noor", createdBy: userId }));
  // Production connections only run a published version (ADR-036).
  const versionId = await db.withWorkspace(ws, (tx) => publishSeeded(tx, bot.id, userId));
  const connection = async (name: string, target: "production" | "draft" = "production") => {
    const conn = await db.withWorkspace(ws, (tx) => createBridgeConnection(tx, { botId: bot.id, name, target }));
    const { key, prefix, secretHash } = generateKey("bridge");
    const record = await db.withWorkspace(ws, (tx) =>
      insertApiKey(tx, { kind: "bridge", name, prefix, secretHash, scopes: [], botId: bot.id, connectionId: conn.id }),
    );
    return { id: conn.id, key, keyId: record.id };
  };
  return { ws, botId: bot.id, versionId, a: await connection("Chatwoot"), b: await connection("WhatsApp") };
}

let shared: Awaited<ReturnType<typeof tenant>>;
beforeAll(async () => {
  shared = await tenant();
});

const ext = () => `chat-${randomBytes(4).toString("hex")}`;
const bearer = (key: string) => ({ authorization: `Bearer ${key}` });

function call(
  key: string,
  method: "GET" | "POST" | "PUT",
  url: string,
  body?: unknown,
  headers: Record<string, string> = {},
) {
  return app.inject({
    method,
    url: `/v1/bridge${url}`,
    headers: { ...bearer(key), ...headers },
    ...(body === undefined ? {} : { payload: body as object }),
  });
}

const send = (key: string, conv: string, body: unknown, query = "", headers: Record<string, string> = {}) =>
  call(key, "POST", `/conversations/${conv}/messages${query}`, body, headers);

const hello = (text = "عايز أعرف حالة الطلب رقم 5678") => ({
  userId: "cw_contact_812",
  user: { name: "منى", locale: "ar-EG", attributes: { plan: "pro", odooPartnerId: 4411 } },
  message: { type: "text", text },
  externalMessageId: `cw_msg_${randomBytes(3).toString("hex")}`,
});

/* ------------------------------------------------------------------ */
/* Contract tests generated from the OpenAPI file                      */
/* ------------------------------------------------------------------ */

describe("contract: every operation built so far, as the OpenAPI file describes it", () => {
  test("the operations under test exist in the OpenAPI file with the methods and paths the API serves", () => {
    const served: Record<string, string> = {
      sendMessage: "post /conversations/{externalConversationId}/messages",
      sendEvent: "post /conversations/{externalConversationId}/events",
      updateUser: "put /users/{externalUserId}",
      getConversation: "get /conversations/{externalConversationId}",
      listMessages: "get /conversations/{externalConversationId}/messages",
      getTurn: "get /turns/{turnId}",
    };
    for (const id of BUILT) {
      const { method, path } = operation(id);
      expect(`${method} ${path}`).toBe(served[id]);
    }
  });

  test.each(BUILT)("%s: success and failure responses conform", async (operationId) => {
    const conv = ext();
    const key = shared.a.key;
    const responses: Awaited<ReturnType<App["inject"]>>[] = [];
    switch (operationId) {
      case "sendMessage":
        responses.push(await send(key, conv, hello()));
        autoWork = true;
        responses.push(await send(key, conv, hello("وكمان سؤال"), "?wait=5"));
        responses.push(await send(key, ext(), { message: { type: "text", text: "بدون مستخدم" } }));
        responses.push(await send("wk_bridge_nope_nope", conv, hello()));
        break;
      case "sendEvent":
        responses.push(
          await call(key, "POST", `/conversations/${conv}/events`, {
            userId: "u-1",
            name: "order_shipped",
            payload: { orderNumber: "5678" },
          }),
        );
        responses.push(await call(key, "POST", `/conversations/${conv}/events`, { userId: "u-1" }));
        break;
      case "updateUser":
        responses.push(await call(key, "PUT", "/users/cw_contact_77", { name: "خالد", attributes: { tier: "gold" } }));
        responses.push(await call(key, "PUT", "/users/cw_contact_77", { email: "not-an-email" }));
        break;
      case "getConversation":
        await send(key, conv, hello());
        responses.push(await call(key, "GET", `/conversations/${conv}`));
        responses.push(await call(key, "GET", `/conversations/${ext()}`));
        break;
      case "listMessages":
        await send(key, conv, hello());
        responses.push(await call(key, "GET", `/conversations/${conv}/messages`));
        responses.push(await call(key, "GET", `/conversations/${ext()}/messages`));
        break;
      case "getTurn": {
        const accepted = (await send(key, conv, hello())).json() as Accepted;
        responses.push(await call(key, "GET", `/turns/${accepted.turnId}`));
        responses.push(await call(key, "GET", `/turns/${newId("turn")}`));
        break;
      }
    }
    expect(responses.length).toBeGreaterThanOrEqual(2);
    for (const res of responses) expectConforms(operationId, res);
  });
});

/* ------------------------------------------------------------------ */
/* Behaviour                                                           */
/* ------------------------------------------------------------------ */

describe("sendMessage", () => {
  test("stores the user, the conversation, the message and the inbox event, then enqueues a turn", async () => {
    const conv = ext();
    const res = await send(shared.a.key, conv, hello());
    expect(res.statusCode).toBe(202);
    const accepted = Accepted.parse(res.json());
    expect(accepted.status).toBe("queued");
    expect(jobs).toEqual([accepted.conversationId]);
    const [event] = await superuserQuery(
      pg.urls,
      "select seq, kind, payload->>'turnId' as turn_id, idempotency_key from inbound_events where conversation_id = $1",
      [accepted.conversationId],
    );
    // No Idempotency-Key was sent, so the message is de-duplicated by its externalMessageId (ADR-024).
    expect(event).toMatchObject({ seq: "1", kind: "message", turn_id: accepted.turnId });
    expect(String(event?.["idempotency_key"])).toMatch(/^xmid:/);
    const conversation = (await call(shared.a.key, "GET", `/conversations/${conv}`)).json();
    expect(conversation).toMatchObject({
      externalId: conv,
      status: "idle",
      user: {
        externalId: "cw_contact_812",
        name: "منى",
        locale: "ar-EG",
        attributes: { plan: "pro", odooPartnerId: 4411 },
      },
    });
    const [row] = await superuserQuery(pg.urls, "select mode from conversations where id = $1", [
      accepted.conversationId,
    ]);
    expect(row).toEqual({ mode: "live" });
  });

  test("the first message of a conversation must name its user; later ones need not", async () => {
    const conv = ext();
    const first = await send(shared.a.key, conv, { message: { type: "text", text: "مرحبا" } });
    expect(first.statusCode).toBe(400);
    expect(first.json()).toMatchObject({ code: "validation_failed", errors: [{ path: "userId" }] });
    expect((await send(shared.a.key, conv, hello())).statusCode).toBe(202);
    expect(
      (await send(shared.a.key, conv, { message: { type: "postback", value: "track", label: "تتبع" } })).statusCode,
    ).toBe(202);
    const other = await send(shared.a.key, conv, {
      userId: "someone-else",
      message: { type: "text", text: "أنا مين؟" },
    });
    expect(other.json()).toMatchObject({
      code: "validation_failed",
      errors: [{ path: "userId", code: "user_mismatch" }],
    });
  });

  test("text over 16 KB is payload_too_large; a bad external id is validation_failed", async () => {
    const big = await send(shared.a.key, ext(), hello("ب".repeat(9_000)));
    expect(big.json()).toMatchObject({ status: 413, code: "payload_too_large" });
    const bad = await send(shared.a.key, "has spaces", hello());
    expect(bad.statusCode).toBe(400);
  });

  test("a message to a handed-off conversation is stored and answered handed_off", async () => {
    const conv = ext();
    const first = Accepted.parse((await send(shared.a.key, conv, hello())).json());
    await superuserQuery(pg.urls, "update conversations set status = 'handed_off' where id = $1", [
      first.conversationId,
    ]);
    const res = Accepted.parse((await send(shared.a.key, conv, hello("فين الموظف؟"))).json());
    expect(res.status).toBe("handed_off");
  });

  test("a draft connection's conversations are emulator traffic, never live", async () => {
    const t = await tenant();
    const draft = await db.withWorkspace(t.ws, (tx) =>
      createBridgeConnection(tx, { botId: t.botId, name: "Emulator", target: "draft" }),
    );
    const { key, prefix, secretHash } = generateKey("bridge");
    await db.withWorkspace(t.ws, (tx) =>
      insertApiKey(tx, {
        kind: "bridge",
        name: "emu",
        prefix,
        secretHash,
        scopes: [],
        botId: t.botId,
        connectionId: draft.id,
      }),
    );
    const accepted = Accepted.parse((await send(key, ext(), hello())).json());
    const [row] = await superuserQuery(pg.urls, "select mode from conversations where id = $1", [
      accepted.conversationId,
    ]);
    expect(row).toEqual({ mode: "emulator" });
  });
});

describe("Idempotency-Key", () => {
  test("a duplicate returns the original response and stores nothing twice", async () => {
    const conv = ext();
    const body = hello();
    const key = `idem-${randomBytes(4).toString("hex")}`;
    const first = await send(shared.a.key, conv, body, "", { "idempotency-key": key });
    const again = await send(shared.a.key, conv, { ...body }, "", { "idempotency-key": key });
    expect(first.statusCode).toBe(202);
    expect(again.statusCode).toBe(202);
    expect(again.json()).toEqual(first.json());
    const id = (first.json() as Accepted).conversationId;
    const [counts] = await superuserQuery(
      pg.urls,
      `select (select count(*)::int from inbound_events where conversation_id = $1) as events,
              (select count(*)::int from messages where conversation_id = $1) as messages`,
      [id],
    );
    expect(counts).toEqual({ events: 1, messages: 1 });
  });

  test("the same key with a different body is idempotency_mismatch", async () => {
    const conv = ext();
    const key = `idem-${randomBytes(4).toString("hex")}`;
    await send(shared.a.key, conv, hello("الأولى"), "", { "idempotency-key": key });
    const res = await send(shared.a.key, conv, hello("التانية"), "", { "idempotency-key": key });
    expect(res.json()).toMatchObject({ status: 409, code: "idempotency_mismatch" });
  });

  test("two requests with the same new key at once give one event and the same answer", async () => {
    const conv = ext();
    const body = hello();
    await send(shared.a.key, conv, body);
    const key = `idem-${randomBytes(4).toString("hex")}`;
    const [x, y] = await Promise.all([
      send(shared.a.key, conv, body, "", { "idempotency-key": key }),
      send(shared.a.key, conv, body, "", { "idempotency-key": key }),
    ]);
    expect(x.json()).toEqual(y.json());
    const [n] = await superuserQuery(
      pg.urls,
      "select count(*)::int as n from inbound_events where idempotency_key = $1",
      [key],
    );
    expect(n).toEqual({ n: 1 });
  });

  test("keys are per connection: connection B may reuse A's key", async () => {
    const key = `idem-${randomBytes(4).toString("hex")}`;
    const a = await send(shared.a.key, ext(), hello(), "", { "idempotency-key": key });
    const b = await send(shared.b.key, ext(), hello(), "", { "idempotency-key": key });
    expect((a.json() as Accepted).conversationId).not.toBe((b.json() as Accepted).conversationId);
  });
});

describe("externalMessageId without an Idempotency-Key (ADR-024)", () => {
  test("a repeated externalMessageId returns the original response and stores nothing twice", async () => {
    const conv = ext();
    const body = { ...hello(), externalMessageId: `wa-${randomBytes(4).toString("hex")}` };
    const first = await send(shared.a.key, conv, body);
    const again = await send(shared.a.key, conv, { ...body });
    expect(first.statusCode).toBe(202);
    expect(again.json()).toEqual(first.json());
    const [counts] = await superuserQuery(
      pg.urls,
      `select (select count(*)::int from inbound_events where conversation_id = $1) as events,
              (select count(*)::int from messages where conversation_id = $1) as messages`,
      [(first.json() as Accepted).conversationId],
    );
    expect(counts).toEqual({ events: 1, messages: 1 });
  });

  test("the same externalMessageId with different content is idempotency_mismatch", async () => {
    const conv = ext();
    const externalMessageId = `wa-${randomBytes(4).toString("hex")}`;
    await send(shared.a.key, conv, { ...hello("الأولى"), externalMessageId });
    const res = await send(shared.a.key, conv, { ...hello("التانية"), externalMessageId });
    expect(res.json()).toMatchObject({ status: 409, code: "idempotency_mismatch" });
  });

  test("the same externalMessageId in another conversation is a new message", async () => {
    const externalMessageId = `wa-${randomBytes(4).toString("hex")}`;
    const a = await send(shared.a.key, ext(), { ...hello(), externalMessageId });
    const b = await send(shared.a.key, ext(), { ...hello(), externalMessageId });
    expect((a.json() as Accepted).messageId).not.toBe((b.json() as Accepted).messageId);
  });

  test("an explicit Idempotency-Key takes precedence over externalMessageId", async () => {
    const conv = ext();
    const externalMessageId = `wa-${randomBytes(4).toString("hex")}`;
    const a = await send(shared.a.key, conv, { ...hello(), externalMessageId }, "", {
      "idempotency-key": `k-one${externalMessageId}`,
    });
    const b = await send(shared.a.key, conv, { ...hello(), externalMessageId }, "", {
      "idempotency-key": `k-two${externalMessageId}`,
    });
    expect((a.json() as Accepted).messageId).not.toBe((b.json() as Accepted).messageId);
  });
});

describe("wait", () => {
  test("returns the turn's messages and events when it finishes in time", async () => {
    autoWork = true;
    const res = await send(shared.a.key, ext(), hello("عايز أعرف طلبي فين"), "?wait=10");
    expect(res.statusCode).toBe(200);
    const result = TurnResult.parse(res.json());
    expect(result.status).toBe("completed");
    expect(result.messages.map((m) => (m.payload as { text: string }).text)).toEqual(["رد: عايز أعرف طلبي فين"]);
    expect(result.events.map((e) => e.type)).toEqual(["message.created", "turn.completed"]);
    expect(result.events.every((e) => e.turnId === result.turnId && e.id.startsWith("evt_"))).toBe(true);
    expect(sleeps).toEqual([10_000]);
  });

  test("answers 202 with the turn id when the turn does not finish in time; the turn can be polled", async () => {
    const res = await send(shared.a.key, ext(), hello(), "?wait=2");
    expect(res.statusCode).toBe(202);
    const accepted = Accepted.parse(res.json());
    const running = TurnResult.parse((await call(shared.a.key, "GET", `/turns/${accepted.turnId}`)).json());
    expect(running).toEqual({
      turnId: accepted.turnId,
      conversationId: accepted.conversationId,
      status: "running",
      messages: [],
      events: [],
    });
    await work(accepted.conversationId);
    const done = TurnResult.parse((await call(shared.a.key, "GET", `/turns/${accepted.turnId}`)).json());
    expect(done.status).toBe("completed");
    expect(done.messages).toHaveLength(1);
  });

  test("wait outside 1–55 seconds is validation_failed", async () => {
    expect((await send(shared.a.key, ext(), hello(), "?wait=56")).statusCode).toBe(400);
    expect((await send(shared.a.key, ext(), hello(), "?wait=0")).statusCode).toBe(400);
  });
});

describe("SSE", () => {
  test("streams the turn's events, typing included, and ends after turn.completed", async () => {
    autoWork = true;
    const res = await send(shared.a.key, ext(), hello("مرحبا"), "", { accept: "text/event-stream" });
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-type"]).toContain("text/event-stream");
    const frames = res.body
      .trim()
      .split("\n\n")
      .map((f) => {
        const [eventLine, dataLine] = f.split("\n");
        return {
          type: eventLine?.slice("event: ".length),
          data: BridgeEvent.parse(JSON.parse(dataLine?.slice("data: ".length) ?? "")),
        };
      });
    expect(frames.map((f) => f.type)).toEqual(["typing", "message.created", "turn.completed"]);
    expect(frames[0]?.data.ephemeral).toBe(true);
  });

  test("partial reply text streams as message.delta for this turn only and never reaches the outbox (ADR-062)", async () => {
    autoWork = true;
    beforeWork = async (conversationId) => {
      const [inbound] = await superuserQuery(
        pg.urls,
        "select payload->>'turnId' as turn_id from inbound_events where conversation_id = $1 and processed_at is null",
        [conversationId],
      );
      const turnId = String(inbound?.["turn_id"]);
      const channel = conversationDeltasChannel(conversationId);
      await publisher.publish(channel, deltaMessage({ turnId, key: `${turnId}:1:0`, index: 0, text: "كورس" }));
      await publisher.publish(channel, "not json");
      await publisher.publish(channel, deltaMessage({ turnId: newId("turn"), key: "other:1:0", index: 0, text: "x" }));
      await publisher.publish(
        channel,
        deltaMessage({ turnId, key: `${turnId}:1:0`, index: 0, text: "كورس Primavera P6 فيه 3 مستويات" }),
      );
    };
    const conv = ext();
    const res = await send(shared.a.key, conv, hello("بكام البريمافيرا؟"), "", { accept: "text/event-stream" });
    const frames = res.body
      .trim()
      .split("\n\n")
      .map((f) => {
        const [eventLine, dataLine] = f.split("\n");
        return {
          type: eventLine?.slice("event: ".length),
          data: BridgeEvent.parse(JSON.parse(dataLine?.slice("data: ".length) ?? "")),
        };
      });
    expect(frames.map((f) => f.type)).toEqual([
      "message.delta",
      "message.delta",
      "typing",
      "message.created",
      "turn.completed",
    ]);
    const deltas = frames.filter((f) => f.data.type === "message.delta").map((f) => f.data);
    expect(deltas.map((d) => (d.type === "message.delta" ? d.data.text : ""))).toEqual([
      "كورس",
      "كورس Primavera P6 فيه 3 مستويات",
    ]);
    expect(deltas.every((d) => d.ephemeral && d.seq === undefined && d.conversation.externalId === conv)).toBe(true);
    const stored = await superuserQuery(
      pg.urls,
      "select count(*)::int as n from outbox_events where type = 'message.delta'",
    );
    expect(stored[0]?.["n"]).toBe(0);
  });
});

describe("updateUser", () => {
  test("merges data into the user; attributes set to null are removed; no turn starts", async () => {
    const u = `cw_contact_${randomBytes(3).toString("hex")}`;
    const first = BridgeUser.parse(
      (
        await call(shared.a.key, "PUT", `/users/${u}`, { name: "منى", attributes: { plan: "pro", city: "القاهرة" } })
      ).json(),
    );
    expect(first).toMatchObject({
      externalId: u,
      name: "منى",
      attributes: { plan: "pro", city: "القاهرة", name: "منى" },
    });
    const second = BridgeUser.parse(
      (await call(shared.a.key, "PUT", `/users/${u}`, { phone: "+201012345678", attributes: { city: null } })).json(),
    );
    expect(second.attributes).toEqual({ plan: "pro", name: "منى", phone: "+201012345678" });
    expect(second.id).toBe(first.id);
    expect(jobs).toEqual([]);
  });
});

describe("ADR-087 §4 user groups (8.21)", () => {
  test("the bridge sets a user's groups; omitted keeps them; an empty list clears them; they are not attributes", async () => {
    const u = `cw_contact_${randomBytes(3).toString("hex")}`;
    const first = BridgeUser.parse(
      (await call(shared.a.key, "PUT", `/users/${u}`, { groups: ["finance", "مبيعات"] })).json(),
    );
    expect(first.groups).toEqual(["finance", "مبيعات"]);
    expect(first.attributes).toEqual({});
    const kept = BridgeUser.parse((await call(shared.a.key, "PUT", `/users/${u}`, { name: "منى" })).json());
    expect(kept.groups).toEqual(["finance", "مبيعات"]);
    const cleared = BridgeUser.parse((await call(shared.a.key, "PUT", `/users/${u}`, { groups: [] })).json());
    expect(cleared.groups).toEqual([]);
  });

  test("groups arrive with a message too, and are bounded", async () => {
    const conv = ext();
    const userId = `cw_contact_${randomBytes(3).toString("hex")}`;
    const sent = await send(shared.a.key, conv, { ...hello(), userId, user: { groups: ["hr"] } });
    expect(sent.statusCode).toBe(202);
    const user = BridgeUser.parse((await call(shared.a.key, "PUT", `/users/${userId}`, {})).json());
    expect(user.groups).toEqual(["hr"]);
    const tooMany = await call(shared.a.key, "PUT", `/users/${userId}`, {
      groups: Array.from({ length: 51 }, (_, i) => `g${i}`),
    });
    expect(tooMany.statusCode).toBe(400);
  });
});

describe("ADR-107 §2 end-user credential", () => {
  const TOKEN = "eyJhbGciOiJIUzI1NiJ9.canary-api-5d1c.sig";
  const hours = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString();
  const stored = async (userId: string) =>
    db.withWorkspace(shared.ws, async (tx) => {
      const rows = (
        await tx.execute(sql`select id from end_users where connection_id = ${shared.a.id} and external_id = ${userId}`)
      ).rows as { id: string }[];
      const id = rows[0]?.id;
      if (!id) return undefined;
      return openEndUserCredential(tx, KEYRING, { workspaceId: shared.ws, endUserId: id, now: new Date() });
    });

  test("arrives with a message, is stored sealed, and no response carries it", async () => {
    const conv = ext();
    const userId = `studio_${randomBytes(3).toString("hex")}`;
    const sent = await send(shared.a.key, conv, {
      ...hello(),
      userId,
      user: { name: "مي", credential: { value: TOKEN, expiresAt: hours(2) } },
    });
    expect(sent.statusCode).toBe(202);
    expect(sent.body).not.toContain("canary");
    expect(await stored(userId)).toBe(TOKEN);

    const conversation = await call(shared.a.key, "GET", `/conversations/${conv}`);
    expect(conversation.body).not.toContain("canary");
    expect(conversation.body).not.toContain("credential");
    const user = await call(shared.a.key, "PUT", `/users/${userId}`, { name: "مي" });
    expect(user.body).not.toContain("canary");
    // The credential is never an attribute: the model reads attributes.
    expect(BridgeUser.parse(user.json()).attributes).toEqual({ name: "مي" });
  });

  test("updateUser sets, refreshes and deletes it; another connection's key cannot reach it", async () => {
    const userId = `studio_${randomBytes(3).toString("hex")}`;
    expect((await call(shared.a.key, "PUT", `/users/${userId}`, { credential: { value: "first" } })).statusCode).toBe(
      200,
    );
    expect(await stored(userId)).toBe("first");
    await call(shared.a.key, "PUT", `/users/${userId}`, { credential: { value: "second", expiresAt: hours(1) } });
    expect(await stored(userId)).toBe("second");
    // The same external id on connection B is another user: A's credential is untouched.
    await call(shared.b.key, "PUT", `/users/${userId}`, { credential: null });
    expect(await stored(userId)).toBe("second");
    await call(shared.a.key, "PUT", `/users/${userId}`, { credential: null });
    expect(await stored(userId)).toBeUndefined();
  });

  test("an expiry in the past or more than 24 hours ahead is refused, never capped", async () => {
    const userId = `studio_${randomBytes(3).toString("hex")}`;
    const past = await call(shared.a.key, "PUT", `/users/${userId}`, {
      credential: { value: "t", expiresAt: hours(-1) },
    });
    expect(past.statusCode).toBe(400);
    const far = await call(shared.a.key, "PUT", `/users/${userId}`, {
      credential: { value: "t", expiresAt: hours(25) },
    });
    expect(far.statusCode).toBe(400);
    expect(far.json()).toMatchObject({ code: "validation_failed" });
    expect(await stored(userId)).toBeUndefined();
  });

  test("a retry with a freshly minted credential is the same request, not an idempotency mismatch", async () => {
    const conv = ext();
    const userId = `studio_${randomBytes(3).toString("hex")}`;
    const base = hello();
    const body = (value: string) => ({ ...base, userId, user: { credential: { value } } });
    const key = { "idempotency-key": `retry-${randomBytes(3).toString("hex")}` };
    const first = await send(shared.a.key, conv, body("token-one"), "", key);
    const second = await send(shared.a.key, conv, body("token-two"), "", key);
    expect(first.statusCode).toBe(202);
    expect(second.statusCode).toBe(202);
    expect(Accepted.parse(second.json()).turnId).toBe(Accepted.parse(first.json()).turnId);
  });
});

describe("listMessages", () => {
  test("pages through the transcript in order with a cursor; Arabic and mixed text come back unchanged", async () => {
    autoWork = false;
    const conv = ext();
    const texts = RTL_FIXTURES.slice(0, 5).map((f) => f.text);
    for (const t of texts) await send(shared.a.key, conv, hello(t));
    const page1 = (await call(shared.a.key, "GET", `/conversations/${conv}/messages?limit=3`)).json() as {
      data: Message[];
      nextCursor: string;
    };
    expect(page1.data).toHaveLength(3);
    const page2 = (
      await call(shared.a.key, "GET", `/conversations/${conv}/messages?limit=3&cursor=${page1.nextCursor}`)
    ).json() as {
      data: Message[];
      nextCursor: string | null;
    };
    expect(page2.nextCursor).toBeNull();
    expect([...page1.data, ...page2.data].map((m) => (m.payload as { text: string }).text)).toEqual(texts);
    const seqs = [...page1.data, ...page2.data].map((m) => m.seq);
    expect([...seqs].sort((a, b) => a - b)).toEqual(seqs);
    expect((await call(shared.a.key, "GET", `/conversations/${conv}/messages?cursor=garbage`)).statusCode).toBe(400);
  });
});

describe("keys and connections", () => {
  test("a key for connection A cannot touch connection B", async () => {
    const conv = ext();
    autoWork = false;
    const b = Accepted.parse((await send(shared.b.key, conv, hello("رسالة على B"))).json());
    await work(b.conversationId);

    // A sees nothing of B's conversation, transcript or turn.
    expect((await call(shared.a.key, "GET", `/conversations/${conv}`)).statusCode).toBe(404);
    expect((await call(shared.a.key, "GET", `/conversations/${conv}/messages`)).statusCode).toBe(404);
    expect((await call(shared.a.key, "GET", `/turns/${b.turnId}`)).statusCode).toBe(404);

    // The same external ids under A are A's own conversation and user, separate from B's.
    const a = Accepted.parse((await send(shared.a.key, conv, hello("رسالة على A"))).json());
    expect(a.conversationId).not.toBe(b.conversationId);
    expect(a.userId).not.toBe(b.userId);
    const bMessages = await superuserQuery(
      pg.urls,
      "select payload->>'text' as text from messages where conversation_id = $1 and direction = 'in'",
      [b.conversationId],
    );
    expect(bMessages).toEqual([{ text: "رسالة على B" }]);
  });

  test("a key from another workspace sees nothing either", async () => {
    const other = await tenant();
    const conv = ext();
    const mine = Accepted.parse((await send(shared.a.key, conv, hello())).json());
    expect((await call(other.a.key, "GET", `/conversations/${conv}`)).statusCode).toBe(404);
    expect((await call(other.a.key, "GET", `/turns/${mine.turnId}`)).statusCode).toBe(404);
  });

  test("no key, a malformed or workspace key, a wrong secret and a revoked key are unauthenticated", async () => {
    const conv = ext();
    const [prefix] = shared.a.key.split("_").slice(2);
    for (const headers of [
      {},
      { authorization: "Bearer nonsense" },
      { authorization: `Bearer ${generateKey("workspace").key}` },
      { authorization: `Bearer wk_bridge_${prefix}_${"x".repeat(32)}` },
    ]) {
      const res = await app.inject({ method: "GET", url: `/v1/bridge/conversations/${conv}`, headers });
      expect(res.json()).toMatchObject({ status: 401, code: "unauthenticated" });
    }
    const t = await tenant();
    await db.withWorkspace(t.ws, (tx) => revokeApiKey(tx, t.a.keyId, new Date()));
    expect((await call(t.a.key, "GET", `/conversations/${conv}`)).json()).toMatchObject({ code: "unauthenticated" });
  });

  test("a disabled connection is connection_disabled", async () => {
    const t = await tenant();
    await db.withWorkspace(t.ws, (tx) =>
      tx.execute(sql`update bridge_connections set status = 'disabled' where id = ${t.a.id}`),
    );
    const res = await send(t.a.key, ext(), hello());
    expect(res.json()).toMatchObject({ status: 409, code: "connection_disabled" });
  });

  test("an archived agent's connections are agent_archived until it is restored (ADR-090)", async () => {
    const t = await tenant();
    await db.withWorkspace(t.ws, (tx) => archiveBot(tx, t.botId, new Date()));
    const refused = await send(t.a.key, ext(), hello());
    expect(refused.json()).toMatchObject({ status: 409, code: "agent_archived" });
    expect((await call(t.b.key, "GET", `/conversations/${ext()}`)).json()).toMatchObject({ code: "agent_archived" });
    await db.withWorkspace(t.ws, (tx) => restoreBot(tx, t.botId, new Date()));
    const accepted = await send(t.a.key, ext(), hello());
    expect(accepted.statusCode, accepted.body).toBe(202);
  });
});

/* ------------------------------------------------------------------ */
/* Versions (task 7.2, ADR-036)                                        */
/* ------------------------------------------------------------------ */

describe("published versions", () => {
  test("a new conversation on a production connection starts on the live version", async () => {
    const conv = ext();
    const res = await send(shared.a.key, conv, hello());
    expect(res.statusCode, res.body).toBe(202);
    const row = await db.withWorkspace(shared.ws, (tx) =>
      tx.execute(sql`select version_id from conversations where id = ${res.json().conversationId}`),
    );
    expect((row.rows[0] as { version_id: string }).version_id).toBe(shared.versionId);
  });

  test("before the first publish, a production connection refuses messages and stores nothing", async () => {
    const userId = newId("usr");
    await superuserQuery(pg.urls, "insert into users (id, email, name) values ($1, $2, 'Builder')", [
      userId,
      `${userId}@example.test`,
    ]);
    const { workspace } = await createWorkspace(db, {
      name: "Unpublished",
      slug: `u-${randomBytes(4).toString("hex")}`,
      ownerUserId: userId,
    });
    const bot = await db.withWorkspace(workspace.id, (tx) =>
      createBot(tx, { name: "مسودة", slug: "draft-only", createdBy: userId }),
    );
    const keyFor = async (target: "production" | "draft") => {
      const conn = await db.withWorkspace(workspace.id, (tx) =>
        createBridgeConnection(tx, { botId: bot.id, name: target, target }),
      );
      const { key, prefix, secretHash } = generateKey("bridge");
      await db.withWorkspace(workspace.id, (tx) =>
        insertApiKey(tx, {
          kind: "bridge",
          name: target,
          prefix,
          secretHash,
          scopes: [],
          botId: bot.id,
          connectionId: conn.id,
        }),
      );
      return key;
    };
    const refused = await send(await keyFor("production"), ext(), hello());
    expect(refused.statusCode).toBe(409);
    expect(refused.json()).toMatchObject({
      code: "bot_not_published",
      fix: "Publish the bot in the Studio, or use a connection with target draft.",
    });
    const stored = await db.withWorkspace(workspace.id, (tx) =>
      tx.execute(sql`select count(*)::int as n from conversations where bot_id = ${bot.id}`),
    );
    expect((stored.rows[0] as { n: number }).n).toBe(0);
    // A draft connection runs the draft and needs no publish.
    expect((await send(await keyFor("draft"), ext(), hello())).statusCode).toBe(202);
  });
});
