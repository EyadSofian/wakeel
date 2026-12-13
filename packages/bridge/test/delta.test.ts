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

  test("a picture's delta carries its address, so the page loads it before the reply ends (ADR-070)", () => {
    const delta = {
      turnId,
      key: `${turnId}:1:0`,
      index: 0,
      text: "",
      image: { url: "https://engosoft.com/web/image/product.template/1109/image_512", alt: "دورة CFM" },
    };
    const parsed = parseDeltaMessage(deltaMessage(delta));
    expect(parsed).toEqual(delta);
    const event = toDeltaEvent(parsed as NonNullable<typeof parsed>, ctx, new Date("2026-11-30T21:00:00.000Z"));
    expect(BridgeEvent.parse(event)).toMatchObject({ data: { image: delta.image, text: "" } });
  });

  test("page cards ride on the delta whole, and a card with a bad address drops the delta (ADR-093)", () => {
    const card = {
      title: "دبلومة إدارة المرافق",
      subtitle: "12500 EGP",
      imageUrl: "https://academy.example.test/fm.webp",
      actions: [{ type: "url" as const, label: "academy.example.test", value: "https://academy.example.test/fm" }],
      source: { kind: "kb_page" as const, documentId: "doc_01kc3m8q2v7x5y9z0a1b2c3d4e" },
    };
    const delta = { turnId, key: `${turnId}:main:1`, index: 0, text: "أنسب دبلومة ليك", cards: [card] };
    const parsed = parseDeltaMessage(deltaMessage(delta));
    expect(parsed).toEqual(delta);
    const event = toDeltaEvent(parsed as NonNullable<typeof parsed>, ctx, new Date("2026-12-13T21:00:00.000Z"));
    expect(BridgeEvent.parse(event)).toMatchObject({ data: { cards: [card] } });
    const bad = { ...delta, cards: [{ ...card, imageUrl: "javascript:alert(1)" }] };
    expect(parseDeltaMessage(JSON.stringify(bad))).toBeUndefined();
  });

  test("a picture with an address that is not http(s) is dropped", () => {
    const raw = JSON.stringify({ turnId, key: "k", index: 0, text: "", image: { url: "javascript:alert(1)" } });
    expect(parseDeltaMessage(raw)).toBeUndefined();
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
