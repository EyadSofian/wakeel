import { applyEvent, emptyTranscript, startTurn, userMessage } from "@wakeel/ui";
import { describe, expect, test } from "vitest";
import { clearHistory, loadHistory, MAX_SAVED_ITEMS, saveHistory } from "../src/client/history";

/**
 * A reload keeps the conversation on the server (the ids are saved), so it must keep what the
 * visitor saw too: before this, a reload showed an empty page while the bot still had the old
 * context, and a stuck conversation looked like a fresh one.
 */

class MemoryStorage {
  readonly data = new Map<string, string>();
  getItem(key: string) {
    return this.data.get(key) ?? null;
  }
  setItem(key: string, value: string) {
    this.data.set(key, value);
  }
  removeItem(key: string) {
    this.data.delete(key);
  }
}

const CONV = "demo_aaaaaaaaaaaaaaaaaaaa";

function answered() {
  let t = startTurn(userMessage(emptyTranscript(), "بكام كورس البريمافيرا؟"));
  t = applyEvent(t, {
    id: "evt_1",
    type: "message.created",
    conversationId: "conv_1",
    turnId: "turn_1",
    createdAt: "2026-11-30T10:00:00.000Z",
    data: {
      message: {
        id: "msg_1",
        direction: "out",
        payload: { type: "text", text: "سعر **Primavera P6** هو 4,500 جنيه", format: "markdown" },
        citations: [],
        createdAt: "2026-11-30T10:00:00.000Z",
      },
    },
  } as never);
  return applyEvent(t, {
    id: "evt_2",
    type: "turn.completed",
    conversationId: "conv_1",
    turnId: "turn_1",
    createdAt: "2026-11-30T10:00:01.000Z",
    data: { durationMs: 900, status: "completed" },
  } as never);
}

describe("demo history", () => {
  test("the messages of a conversation come back after a reload; the last answer stays usable", () => {
    const store = new MemoryStorage();
    saveHistory(store, CONV, answered());
    const back = loadHistory(store, CONV);
    expect(back.running).toBe(false);
    expect(back.items.map((i) => (i.kind === "message" ? [i.direction, i.payload.type, i.live] : i.kind))).toEqual([
      ["in", "text", false],
      ["out", "text", true],
    ]);
    // A new user message after a reload gets a key that does not collide with the restored ones.
    const next = userMessage(back, "تمام");
    expect(new Set(next.items.map((i) => i.key)).size).toBe(next.items.length);
  });

  test("errors, notices and partial text are not saved", () => {
    const store = new MemoryStorage();
    const t = answered();
    saveHistory(store, CONV, {
      ...t,
      items: [
        ...t.items,
        { kind: "problem", key: "p1", title: "تعذّر", fix: "أعد" },
        { kind: "partial", key: "turn_2:1:0", text: "جاري" },
      ],
    });
    expect(loadHistory(store, CONV).items.every((i) => i.kind === "message")).toBe(true);
  });

  test("another conversation's history is never shown", () => {
    const store = new MemoryStorage();
    saveHistory(store, CONV, answered());
    expect(loadHistory(store, "demo_cccccccccccccccccccc").items).toEqual([]);
  });

  test("a tampered or broken entry is dropped instead of rendered", () => {
    const store = new MemoryStorage();
    saveHistory(store, CONV, answered());
    const key = [...store.data.keys()][0] as string;
    const saved = JSON.parse(store.data.get(key) as string) as { items: unknown[] };
    saved.items.push({ kind: "message", direction: "out", payload: { type: "html", html: "<img onerror>" } });
    store.data.set(key, JSON.stringify(saved));
    expect(loadHistory(store, CONV).items).toHaveLength(2);
    store.data.set(key, "{not json");
    expect(loadHistory(store, CONV).items).toEqual([]);
  });

  test("only the newest messages are kept", () => {
    const store = new MemoryStorage();
    let t = emptyTranscript();
    for (let i = 0; i < MAX_SAVED_ITEMS + 10; i++) t = userMessage(t, `رسالة ${i}`);
    saveHistory(store, CONV, t);
    const back = loadHistory(store, CONV);
    expect(back.items).toHaveLength(MAX_SAVED_ITEMS);
    const last = back.items.at(-1);
    expect(last?.kind === "message" && last.payload.type === "text" ? last.payload.text : "").toBe(
      `رسالة ${MAX_SAVED_ITEMS + 9}`,
    );
  });

  test("blocked storage neither throws nor shows anything", () => {
    const blocked = {
      getItem: () => {
        throw new Error("SecurityError");
      },
      setItem: () => {
        throw new Error("QuotaExceededError");
      },
      removeItem: () => {
        throw new Error("SecurityError");
      },
    };
    expect(() => saveHistory(blocked, CONV, answered())).not.toThrow();
    expect(loadHistory(blocked, CONV).items).toEqual([]);
    expect(() => clearHistory(blocked)).not.toThrow();
    expect(loadHistory(undefined, CONV).items).toEqual([]);
  });

  test("starting a new conversation forgets the old one", () => {
    const store = new MemoryStorage();
    saveHistory(store, CONV, answered());
    clearHistory(store);
    expect(loadHistory(store, CONV).items).toEqual([]);
  });
});
