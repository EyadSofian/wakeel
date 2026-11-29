import { BridgeEvent, newId } from "@wakeel/contracts";
import { describe, expect, test } from "vitest";
import { conversationDeltasChannel, deltaMessage, parseDeltaMessage, toDeltaEvent } from "../src/index";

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
