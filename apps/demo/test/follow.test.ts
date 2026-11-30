import { API_VERSION, type BridgeEvent, newId } from "@wakeel/contracts";
import { describe, expect, test } from "vitest";
import { followTurn } from "../src/client/api";

/**
 * After the stream drops, the page follows the same turn until it ends, instead of showing "try again"
 * while the bot is still answering (Engosoft demo, 2026-11-30: the reply came 43 s after the page gave up).
 */

const ids = { conversationId: "demo_aaaaaaaaaaaaaaaaaaaa", userId: "demo_bbbbbbbbbbbbbbbbbbbb" };
const turnId = newId("turn");
const event = (type: "message.created" | "turn.completed"): BridgeEvent =>
  ({
    id: newId("evt"),
    apiVersion: API_VERSION,
    createdAt: "2026-11-30T00:01:11.000Z",
    connectionId: newId("conn"),
    botId: newId("bot"),
    conversation: { id: newId("conv"), externalId: ids.conversationId },
    user: { id: newId("eu"), externalId: ids.userId },
    turnId,
    seq: 1,
    ephemeral: false,
    type,
    data:
      type === "turn.completed"
        ? { status: "waiting", messageCount: 1, durationMs: 62_000 }
        : {
            message: {
              id: newId("msg"),
              conversationId: newId("conv"),
              seq: 2,
              direction: "out",
              payload: { type: "text", text: "تمام، دي المقارنة", format: "markdown" },
              citations: [],
              createdAt: "2026-11-30T00:01:11.000Z",
            },
          },
  }) as BridgeEvent;

function server(replies: (() => Response | Promise<Response>)[]) {
  const urls: string[] = [];
  const fetchFn = (async (url: string) => {
    urls.push(String(url));
    const next = replies.shift();
    if (!next) throw new Error("no more replies");
    return next();
  }) as typeof fetch;
  return { urls, fetchFn };
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("followTurn", () => {
  test("asks for the same turn until it ends, and hands over every event", async () => {
    const answer = event("message.created");
    const done = event("turn.completed");
    const s = server([
      () => json({ status: "running", events: [] }),
      () => {
        throw new TypeError("network changed");
      },
      () => json({ status: "running", events: [answer] }),
      () => json({ status: "waiting", events: [answer, done] }),
    ]);
    const seen: BridgeEvent[] = [];
    const ended = await followTurn(ids, turnId, (e) => seen.push(e), { fetchFn: s.fetchFn, sleep: async () => {} });
    expect(ended).toBe(true);
    expect(seen.map((e) => e.type)).toEqual(["message.created", "message.created", "turn.completed"]);
    expect(s.urls[0]).toBe(`api/turns/${turnId}?conversation=${ids.conversationId}`);
  });

  test("gives up after its time limit and says the turn did not end", async () => {
    let clock = 0;
    const s = server(Array.from({ length: 100 }, () => () => json({ status: "running", events: [] })));
    const ended = await followTurn(ids, turnId, () => {}, {
      fetchFn: s.fetchFn,
      sleep: async (ms) => {
        clock += ms;
      },
      now: () => clock,
      maxMs: 10_000,
    });
    expect(ended).toBe(false);
    expect(s.urls.length).toBeLessThanOrEqual(6);
  });

  test("a turn the server will not show (404) stops at once", async () => {
    const s = server([() => new Response("", { status: 404 })]);
    expect(await followTurn(ids, turnId, () => {}, { fetchFn: s.fetchFn, sleep: async () => {} })).toBe(false);
    expect(s.urls).toHaveLength(1);
  });
});
