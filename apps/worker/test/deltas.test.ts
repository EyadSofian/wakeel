import { parseActivityMessage, parseDeltaMessage } from "@wakeel/bridge";
import { FakeClock } from "@wakeel/testing";
import { describe, expect, test } from "vitest";
import { createDeltaPublisher, deltaInterval } from "../src/turn/deltas";

/**
 * ADR-062, ADR-091: partial text goes out at most every 50 ms per message, stretching to 250 ms as
 * the text grows so the bytes stay bounded, and the latest text always goes.
 */

function setup() {
  const clock = new FakeClock();
  const sent: { channel: string; text: string; key: string; image?: { url: string } }[] = [];
  const publisher = createDeltaPublisher({
    conversationId: "conv_1",
    turnId: "turn_1",
    publish: async (channel, message) => {
      const d = parseDeltaMessage(message);
      if (d) sent.push({ channel, text: d.text, key: d.key, ...(d.image ? { image: d.image } : {}) });
    },
    clock,
    onError: () => {},
  });
  return { clock, sent, publisher };
}

describe("delta publisher", () => {
  test("the first text goes at once, then at most one per 50 ms, ending with the latest", async () => {
    const { clock, sent, publisher } = setup();
    publisher.partial({ key: "turn_1:1:0", index: 0, text: "كورس" });
    publisher.partial({ key: "turn_1:1:0", index: 0, text: "كورس Primavera" });
    publisher.partial({ key: "turn_1:1:0", index: 0, text: "كورس Primavera P6" });
    expect(sent.map((s) => s.text)).toEqual(["كورس"]);
    await clock.advance(49);
    expect(sent).toHaveLength(1);
    await clock.advance(1);
    expect(sent.map((s) => s.text)).toEqual(["كورس", "كورس Primavera P6"]);
    expect(sent.every((s) => s.channel === "conversation-deltas:conv_1")).toBe(true);
  });

  test("a long message is sent less often: the window grows with its length, up to 250 ms", async () => {
    expect(deltaInterval(0)).toBe(50);
    expect(deltaInterval(1_600)).toBe(50);
    expect(deltaInterval(4_000)).toBe(125);
    expect(deltaInterval(8_000)).toBe(250);
    expect(deltaInterval(16_000)).toBe(250);
    const { clock, sent, publisher } = setup();
    const long = "ن".repeat(8_000);
    publisher.partial({ key: "turn_1:1:0", index: 0, text: long });
    publisher.partial({ key: "turn_1:1:0", index: 0, text: `${long}ص` });
    await clock.advance(249);
    expect(sent).toHaveLength(1);
    await clock.advance(1);
    expect(sent).toHaveLength(2);
  });

  test("flush sends the pending text now and clears the timer", async () => {
    const { clock, sent, publisher } = setup();
    publisher.partial({ key: "turn_1:1:0", index: 0, text: "a" });
    publisher.partial({ key: "turn_1:1:0", index: 0, text: "ab" });
    publisher.flush();
    expect(sent.map((s) => s.text)).toEqual(["a", "ab"]);
    expect(clock.pending()).toBe(0);
  });

  test("a new message flushes the previous one's latest text first", async () => {
    const { sent, publisher } = setup();
    publisher.partial({ key: "turn_1:1:0", index: 0, text: "أهلاً" });
    publisher.partial({ key: "turn_1:1:0", index: 0, text: "أهلاً بيك" });
    publisher.partial({ key: "turn_1:1:1", index: 1, text: "تحب" });
    expect(sent.map((s) => [s.key, s.text])).toEqual([
      ["turn_1:1:0", "أهلاً"],
      ["turn_1:1:0", "أهلاً بيك"],
      ["turn_1:1:1", "تحب"],
    ]);
  });

  test("a picture goes at once, inside the window, after the text before it (ADR-070)", async () => {
    const { sent, publisher } = setup();
    const image = { url: "https://engosoft.com/web/image/product.template/1109/image_512" };
    publisher.partial({ key: "turn_1:1:0", index: 0, text: "دورة" });
    publisher.partial({ key: "turn_1:1:0", index: 0, text: "دورة CFM" });
    publisher.partial({ key: "turn_1:1:1", index: 1, text: "", image });
    expect(sent.map((s) => [s.key, s.text, s.image?.url])).toEqual([
      ["turn_1:1:0", "دورة", undefined],
      ["turn_1:1:0", "دورة CFM", undefined],
      ["turn_1:1:1", "", image.url],
    ]);
  });

  test("close sends what is pending and stops the timer", async () => {
    const { clock, sent, publisher } = setup();
    publisher.partial({ key: "turn_1:1:0", index: 0, text: "a" });
    publisher.partial({ key: "turn_1:1:0", index: 0, text: "ab" });
    publisher.close();
    expect(sent.map((s) => s.text)).toEqual(["a", "ab"]);
    expect(clock.pending()).toBe(0);
    publisher.partial({ key: "turn_1:1:0", index: 0, text: "abc" });
    expect(sent).toHaveLength(2);
  });

  test("a failed publish is reported, not thrown", async () => {
    const clock = new FakeClock();
    const errors: unknown[] = [];
    const publisher = createDeltaPublisher({
      conversationId: "conv_1",
      turnId: "turn_1",
      publish: async () => {
        throw new Error("redis down");
      },
      clock,
      onError: (err) => errors.push(err),
    });
    expect(() => publisher.partial({ key: "turn_1:1:0", index: 0, text: "x" })).not.toThrow();
    await clock.advance(0);
    expect(errors).toHaveLength(1);
  });
});

describe("activity (ADR-067)", () => {
  test("goes at once, only when it changes, and not after close", () => {
    const sent: string[] = [];
    const publisher = createDeltaPublisher({
      conversationId: "conv_1",
      turnId: "turn_1",
      publish: async (_channel, message) => {
        const a = parseActivityMessage(message);
        if (a) sent.push(a.activity);
      },
      clock: new FakeClock(),
      onError: () => {},
    });
    publisher.activity("thinking");
    publisher.activity("thinking");
    publisher.activity("looking_up");
    publisher.close();
    publisher.activity("thinking");
    expect(sent).toEqual(["thinking", "looking_up"]);
  });
});
