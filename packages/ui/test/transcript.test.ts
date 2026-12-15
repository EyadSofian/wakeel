import { describe, expect, test } from "vitest";
import { applyEvent, emptyTranscript, renderKey, startTurn, userMessage } from "../src/conversation/transcript";
import { withoutOpenMarks } from "../src/conversation/use-revealed-text";

/** ADR-091: what the transcript keeps while a reply streams, and how it hands over to the final text. */

const delta = (id: string, text: string, key = "turn_1:main:1") =>
  ({ id, type: "message.delta", turnId: "turn_1", ephemeral: true, data: { key, index: 0, text } }) as never;
const created = (id: string, text: string) =>
  ({
    id,
    type: "message.created",
    turnId: "turn_1",
    data: {
      message: {
        id: "msg_1",
        direction: "out",
        payload: { type: "text", text, format: "markdown" },
        citations: [],
        createdAt: "2026-12-12T10:00:00.000Z",
      },
    },
  }) as never;

describe("streamed transcript", () => {
  test("the final message is rendered under the partial's key, so the bubble that streamed it stays", () => {
    let t = startTurn(userMessage(emptyTranscript(), "عايز أعرف تفاصيل كورس الـ PMP"));
    t = applyEvent(t, delta("evt_1", "أهلاً بيك"));
    const partialKey = renderKey(t.items.at(-1) as never);
    t = applyEvent(t, created("evt_2", "أهلاً بيك! دورة PMP"));
    const message = t.items.at(-1);
    expect(message).toMatchObject({ kind: "message", key: "msg_1", streamKey: "turn_1:main:1" });
    expect(renderKey(message as never)).toBe(partialKey);
  });

  test("a message that arrives without a partial keeps its own key", () => {
    const t = applyEvent(startTurn(emptyTranscript()), created("evt_1", "Hello"));
    expect(renderKey(t.items.at(-1) as never)).toBe("msg_1");
  });

  test("delta ids are not kept: hundreds stream per reply and each replaces the last", () => {
    let t = startTurn(emptyTranscript());
    for (let i = 0; i < 300; i++) t = applyEvent(t, delta(`evt_d${i}`, "x".repeat(i + 1)));
    expect(t.seen.size).toBe(0);
    expect(t.items).toHaveLength(1);
    expect(t.items[0]).toMatchObject({ kind: "partial", text: "x".repeat(300) });
    t = applyEvent(t, created("evt_c", "done"));
    expect(t.seen.has("evt_c")).toBe(true);
  });
});

describe("page cards in the transcript (ADR-093)", () => {
  const card = (n: number) => ({
    title: `دبلومة ${n}`,
    imageUrl: `https://academy.example.test/${n}.webp`,
    actions: [{ type: "url", label: "academy.example.test", value: `https://academy.example.test/c/${n}` }],
    source: { kind: "kb_page", documentId: `doc_01kc3m8q2v7x5y9z0a1b2c3d4${n}` },
  });
  const withCards = (id: string, text: string, cards: unknown[]) =>
    ({
      id,
      type: "message.delta",
      turnId: "turn_1",
      ephemeral: true,
      data: { key: "turn_1:main:1", index: 0, text, cards },
    }) as never;
  const stored = (id: string, msgId: string, payload: unknown) =>
    ({
      id,
      type: "message.created",
      turnId: "turn_1",
      data: { message: { id: msgId, direction: "out", payload, citations: [], createdAt: "2026-12-13T10:00:00.000Z" } },
    }) as never;

  test("cards get their own slot right under the text; the stored text and card keep their render keys", () => {
    let t = startTurn(userMessage(emptyTranscript(), "عايز كورس إدارة مرافق"));
    t = applyEvent(t, delta("evt_1", "أنسب دبلومة ليك"));
    t = applyEvent(t, withCards("evt_2", "أنسب دبلومة ليك", [card(1)]));
    t = applyEvent(t, withCards("evt_3", "أنسب دبلومة ليك هي إدارة المرافق.", [card(1), card(2)]));
    const keys = t.items.map((i) => renderKey(i));
    expect(keys).toEqual(["local-1", "turn_1:main:1", "turn_1:main:1#cards"]);
    expect(t.items[2]).toMatchObject({ kind: "partial", cards: [card(1), card(2)] });

    t = applyEvent(
      t,
      stored("evt_4", "msg_1", { type: "text", text: "أنسب دبلومة ليك هي إدارة المرافق.", format: "markdown" }),
    );
    // The text took the text's place; the cards slot is still there, under it.
    expect(t.items.map((i) => renderKey(i))).toEqual(keys);
    expect(t.items[1]).toMatchObject({ kind: "message", key: "msg_1" });
    expect(t.items[2]).toMatchObject({ kind: "partial", key: "turn_1:main:1#cards" });

    t = applyEvent(t, stored("evt_5", "msg_2", { type: "carousel", items: [card(1), card(2)] }));
    expect(t.items.map((i) => renderKey(i))).toEqual(keys);
    expect(t.items[2]).toMatchObject({ kind: "message", key: "msg_2", streamKey: "turn_1:main:1#cards" });
  });

  test("a card message with no slot (no deltas, a page that reloaded) is appended after the text", () => {
    let t = startTurn(emptyTranscript());
    t = applyEvent(t, stored("evt_1", "msg_1", { type: "text", text: "أنسب دبلومة ليك.", format: "markdown" }));
    t = applyEvent(t, stored("evt_2", "msg_2", { type: "card", ...card(1) }));
    expect(t.items.map((i) => (i.kind === "message" ? i.payload.type : i.kind))).toEqual(["text", "card"]);
  });

  test("a builder's card is not a page card: it takes the text partial's place as before", () => {
    let t = startTurn(emptyTranscript());
    t = applyEvent(t, delta("evt_1", "…"));
    const builderCard = { type: "card", title: "PMP", actions: [] };
    t = applyEvent(t, stored("evt_2", "msg_1", builderCard));
    expect(t.items).toEqual([expect.objectContaining({ kind: "message", streamKey: "turn_1:main:1" })]);
  });
});

describe("withoutOpenMarks", () => {
  test("drops an unclosed bold or code marker at the end of revealed text", () => {
    expect(withoutOpenMarks("دورة **إدارة المشروعات")).toBe("دورة إدارة المشروعات");
    expect(withoutOpenMarks("Run `pnpm che")).toBe("Run pnpm che");
    expect(withoutOpenMarks("**Course details:** Leng")).toBe("**Course details:** Leng");
    expect(withoutOpenMarks("**تفاصيل** و **المواعيد")).toBe("**تفاصيل** و المواعيد");
  });
});
