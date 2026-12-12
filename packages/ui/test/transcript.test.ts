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

describe("withoutOpenMarks", () => {
  test("drops an unclosed bold or code marker at the end of revealed text", () => {
    expect(withoutOpenMarks("دورة **إدارة المشروعات")).toBe("دورة إدارة المشروعات");
    expect(withoutOpenMarks("Run `pnpm che")).toBe("Run pnpm che");
    expect(withoutOpenMarks("**Course details:** Leng")).toBe("**Course details:** Leng");
    expect(withoutOpenMarks("**تفاصيل** و **المواعيد")).toBe("**تفاصيل** و المواعيد");
  });
});
