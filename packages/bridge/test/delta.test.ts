import { BridgeEvent, newId } from "@wakeel/contracts";
import { describe, expect, test } from "vitest";
import {
  activityMessage,
  conversationDeltasChannel,
  deltaMessage,
  parseActivityMessage,
  parseDeltaMessage,
  toActivityEvent,
  toDeltaEvent,
} from "../src/index";

/** ADR-062: partial reply text travels worker → Redis → API SSE, never through the outbox. */

const ctx = {
  connectionId: newId("conn"),
  botId: newId("bot"),
  conversation: { id: newId("conv"), externalId: "demo_abcdefghijklmnop" },
  user: { id: newId("eu"), externalId: "demo_qrstuvwxyzabcdef" },
};
const turnId = newId("turn");

describe("partial text deltas", () => {
  test("the channel is per conversation", () => {
    expect(conversationDeltasChannel("conv_1")).toBe("conversation-deltas:conv_1");
  });

  test("a delta survives the trip through Redis and becomes a valid ephemeral SSE event", () => {
    const delta = { turnId, key: `${turnId}:1:0`, index: 0, text: "كورس Primavera P6 فيه 3 مستويات" };
    const parsed = parseDeltaMessage(deltaMessage(delta));
    expect(parsed).toEqual(delta);
    const event = toDeltaEvent(parsed as NonNullable<typeof parsed>, ctx, new Date("2026-11-29T21:00:00.000Z"));
    expect(BridgeEvent.parse(event)).toEqual(event);
    expect(event).toMatchObject({
      type: "message.delta",
      ephemeral: true,
      turnId,
      conversation: ctx.conversation,
      data: { key: delta.key, index: 0, text: delta.text },
    });
    expect(event).not.toHaveProperty("seq");
  });

  test.each([
    "",
    "not json",
    "{}",
    JSON.stringify({ turnId, key: "k", index: -1, text: "x" }),
    JSON.stringify({ turnId, key: "k", index: 0, text: "ا".repeat(16_001) }),
  ])("a malformed message is dropped, not thrown: %s", (raw) => {
    expect(parseDeltaMessage(raw)).toBeUndefined();
  });
});

describe("activity (ADR-067)", () => {
  test("round-trips to an ephemeral typing event with its activity", () => {
    const raw = activityMessage({ turnId: "turn_01m7a256m0a13warwhczsjhx9b", activity: "looking_up" });
    const parsed = parseActivityMessage(raw);
    expect(parsed).toEqual({ turnId: "turn_01m7a256m0a13warwhczsjhx9b", activity: "looking_up" });
    const event = toActivityEvent(parsed as NonNullable<typeof parsed>, ctx, new Date("2026-11-30T15:00:00.000Z"));
    expect(event).toMatchObject({ type: "typing", ephemeral: true, data: { state: "on", activity: "looking_up" } });
  });

  test("a delta is not an activity, and an activity is not a delta", () => {
    const delta = deltaMessage({ turnId: "turn_x", key: "turn_x:1:0", index: 0, text: "أهلاً" });
    expect(parseActivityMessage(delta)).toBeUndefined();
    expect(parseDeltaMessage(activityMessage({ turnId: "turn_x", activity: "thinking" }))).toBeUndefined();
    expect(parseActivityMessage('{"kind":"activity","turnId":"t","activity":"sleeping"}')).toBeUndefined();
    expect(parseActivityMessage("not json")).toBeUndefined();
  });
});
