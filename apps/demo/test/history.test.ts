import { applyEvent, emptyTranscript, startTurn, userMessage, userPostback } from "@wakeel/ui";
import { describe, expect, test } from "vitest";
import { forgetChat, listChats, loadHistory, MAX_CHATS, MAX_SAVED_ITEMS, saveHistory } from "../src/client/history";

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
const IDS = { conversationId: CONV, userId: "demo_uuuuuuuuuuuuuuuuuuuu", mode: "customer" as const };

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
    saveHistory(store, IDS, answered());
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
    saveHistory(store, IDS, {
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
    saveHistory(store, IDS, answered());
    expect(loadHistory(store, "demo_cccccccccccccccccccc").items).toEqual([]);
  });

  test("a tampered or broken entry is dropped instead of rendered", () => {
    const store = new MemoryStorage();
    saveHistory(store, IDS, answered());
    const key = "wakeel-demo-chats";
    const saved = JSON.parse(store.data.get(key) as string) as { items: unknown[] }[];
    saved[0]?.items.push({ kind: "message", direction: "out", payload: { type: "html", html: "<img onerror>" } });
    store.data.set(key, JSON.stringify(saved));
    expect(loadHistory(store, CONV).items).toHaveLength(2);
    store.data.set(key, "{not json");
    expect(loadHistory(store, CONV).items).toEqual([]);
  });

  test("only the newest messages are kept", () => {
    const store = new MemoryStorage();
    let t = emptyTranscript();
    for (let i = 0; i < MAX_SAVED_ITEMS + 10; i++) t = userMessage(t, `رسالة ${i}`);
    saveHistory(store, IDS, t);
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
    expect(() => saveHistory(blocked, IDS, answered())).not.toThrow();
    expect(loadHistory(blocked, CONV).items).toEqual([]);
    expect(() => forgetChat(blocked, CONV)).not.toThrow();
    expect(listChats(blocked)).toEqual([]);
    expect(loadHistory(undefined, CONV).items).toEqual([]);
  });

  test("starting a new conversation keeps the old one, and it opens again as it was", () => {
    const store = new MemoryStorage();
    saveHistory(store, IDS, answered(), 1_000);
    const next = { conversationId: "demo_bbbbbbbbbbbbbbbbbbbb", userId: "demo_vvvvvvvvvvvvvvvvvvvv" };
    saveHistory(store, next, emptyTranscript(), 2_000);
    // A new conversation with nothing in it yet is not listed.
    expect(listChats(store).map((c) => c.conversationId)).toEqual([CONV]);
    saveHistory(store, next, userMessage(emptyTranscript(), "عايز كورس Revit"), 3_000);
    expect(listChats(store)).toEqual([
      { ...next, title: "عايز كورس Revit", updatedAt: 3_000, messages: 1 },
      { ...IDS, title: "بكام كورس البريمافيرا؟", updatedAt: 1_000, messages: 2 },
    ]);
    expect(loadHistory(store, CONV).items).toHaveLength(2);
  });

  test("opening a conversation without adding to it keeps its place in the list", () => {
    const store = new MemoryStorage();
    saveHistory(store, IDS, answered(), 1_000);
    saveHistory(
      store,
      { conversationId: "demo_bbbbbbbbbbbbbbbbbbbb", userId: "demo_v" },
      userMessage(emptyTranscript(), "x"),
      2_000,
    );
    saveHistory(store, IDS, loadHistory(store, CONV), 5_000);
    expect(listChats(store).map((c) => [c.conversationId, c.updatedAt])).toEqual([
      ["demo_bbbbbbbbbbbbbbbbbbbb", 2_000],
      [CONV, 1_000],
    ]);
  });

  test("the title is the visitor's words: a quoted reply is left out and a picked button is its label", () => {
    const store = new MemoryStorage();
    const quoted = userMessage(emptyTranscript(), "↩️ ردًا على: «أنصحك بالمسار»\n\nطب والسعر كام؟");
    saveHistory(store, IDS, quoted);
    expect(listChats(store)[0]?.title).toBe("طب والسعر كام؟");
    saveHistory(store, IDS, userPostback(emptyTranscript(), "explore", "أعرّفني بالخيارات"));
    expect(listChats(store)[0]?.title).toBe("أعرّفني بالخيارات");
    saveHistory(store, IDS, userMessage(emptyTranscript(), "ك".repeat(200)));
    expect(listChats(store)[0]?.title).toBe(`${"ك".repeat(80)}…`);
  });

  test("only the most recently used conversations are kept", () => {
    const store = new MemoryStorage();
    for (let i = 0; i < MAX_CHATS + 3; i++) {
      const id = `demo_${String(i).padStart(20, "0")}`;
      saveHistory(store, { conversationId: id, userId: id }, userMessage(emptyTranscript(), `سؤال ${i}`), i);
    }
    const list = listChats(store);
    expect(list).toHaveLength(MAX_CHATS);
    expect(list[0]?.title).toBe(`سؤال ${MAX_CHATS + 2}`);
  });

  test("when the browser is full, the oldest conversations go first", () => {
    const store = new MemoryStorage();
    saveHistory(store, IDS, answered(), 1);
    saveHistory(
      store,
      { conversationId: "demo_bbbbbbbbbbbbbbbbbbbb", userId: "demo_v" },
      userMessage(emptyTranscript(), "x"),
      2,
    );
    // Room for one conversation only.
    const limit = (store.data.get("wakeel-demo-chats") as string).length - 1;
    const setItem = store.setItem.bind(store);
    store.setItem = (key: string, value: string) => {
      if (value.length > limit) throw new Error("QuotaExceededError");
      setItem(key, value);
    };
    saveHistory(
      store,
      { conversationId: "demo_cccccccccccccccccccc", userId: "demo_w" },
      userMessage(emptyTranscript(), "y"),
      3,
    );
    expect(listChats(store).map((c) => c.updatedAt)).toEqual([3, 2]);
  });

  test("a conversation kept before past conversations existed still opens, and moves to the list", () => {
    const store = new MemoryStorage();
    const legacy = {
      conversationId: CONV,
      items: [{ kind: "message", direction: "in", payload: { type: "text", text: "قديم", format: "plain" } }],
    };
    store.setItem("wakeel-demo-history", JSON.stringify(legacy));
    const back = loadHistory(store, CONV);
    expect(back.items).toHaveLength(1);
    saveHistory(store, IDS, back);
    expect(store.data.has("wakeel-demo-history")).toBe(false);
    expect(listChats(store).map((c) => c.title)).toEqual(["قديم"]);
  });

  test("a conversation can be forgotten", () => {
    const store = new MemoryStorage();
    saveHistory(store, IDS, answered());
    forgetChat(store, CONV);
    expect(listChats(store)).toEqual([]);
    expect(loadHistory(store, CONV).items).toEqual([]);
  });

  test("a list entry with ids that are not the demo's is dropped", () => {
    const store = new MemoryStorage();
    store.setItem(
      "wakeel-demo-chats",
      JSON.stringify([{ conversationId: "conv_x", userId: "u", title: "t", updatedAt: 1, items: [] }]),
    );
    expect(listChats(store)).toEqual([]);
  });
});
