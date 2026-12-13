import { AgentSpec } from "@wakeel/contracts/browser";
import { describe, expect, test } from "vitest";
import { createAgentStore, HISTORY_LIMIT } from "./store";

/** Undo and redo in Build (ADR-089): every edit, add, removal and Architect change is one step. */

const spec = AgentSpec.parse({
  specVersion: 1,
  name: "Agent",
  instructions: "Answer questions clearly and briefly.",
  model: { id: "gpt-6.1-terra" },
});
const view = { botId: "bot_1", rev: 3, spec, updatedAt: "", publishedVersionId: null, issues: [] };

function setup() {
  const pending: (() => void)[] = [];
  let now = 1_000_000;
  const saves: string[] = [];
  const store = createAgentStore(view, {
    save: async (rev, s) => {
      saves.push(s.name);
      return { rev: rev + 1, spec: s };
    },
    reload: async () => view,
    timers: { setTimeout: (fn: () => void) => pending.push(fn), clearTimeout: () => pending.splice(0) },
    now: () => now,
  });
  return {
    store,
    saves,
    tick: (ms: number) => {
      now += ms;
    },
    fire: () => {
      for (const fn of pending.splice(0)) fn();
    },
  };
}

describe("agent store history", () => {
  test("nothing to undo or redo on a fresh draft", () => {
    const { store } = setup();
    expect(store.getState()).toMatchObject({ canUndo: false, canRedo: false });
    store.getState().undo();
    store.getState().redo();
    expect(store.getState().candidate.name).toBe("Agent");
  });

  test("undo brings back the previous draft and saves it; redo goes forward again", async () => {
    const t = setup();
    const { store } = t;
    store.getState().edit((c) => ({ ...c, name: "One" }));
    t.tick(2000);
    store.getState().edit((c) => ({ ...c, name: "Two" }));
    expect(store.getState().canUndo).toBe(true);

    store.getState().undo();
    expect(store.getState()).toMatchObject({ candidate: { name: "One" }, spec: { name: "One" }, save: "pending" });
    expect(store.getState().canRedo).toBe(true);
    t.fire();
    await store.getState().flush();
    expect(t.saves.at(-1)).toBe("One");

    store.getState().undo();
    expect(store.getState().candidate.name).toBe("Agent");
    expect(store.getState().canUndo).toBe(false);

    store.getState().redo();
    store.getState().redo();
    expect(store.getState().candidate.name).toBe("Two");
    expect(store.getState().canRedo).toBe(false);
  });

  test("typing in one field within the save delay is one step", () => {
    const t = setup();
    const { store } = t;
    for (const name of ["A", "Ag", "Age", "Agen"]) {
      store.getState().edit((c) => ({ ...c, name }));
      t.tick(200);
    }
    store.getState().undo();
    expect(store.getState().candidate.name).toBe("Agent");
    expect(store.getState().canUndo).toBe(false);
  });

  test("a new edit after an undo drops the redo steps", () => {
    const t = setup();
    const { store } = t;
    store.getState().edit((c) => ({ ...c, name: "One" }));
    t.tick(2000);
    store.getState().undo();
    t.tick(2000);
    store.getState().edit((c) => ({ ...c, name: "Other" }));
    expect(store.getState().canRedo).toBe(false);
  });

  test("an Architect change is a step of its own and can be undone", () => {
    const t = setup();
    const { store } = t;
    store.getState().replace({ rev: 8, spec: { ...spec, name: "مساعد المبيعات" } });
    expect(store.getState()).toMatchObject({ rev: 8, canUndo: true, save: "saved" });
    store.getState().undo();
    expect(store.getState()).toMatchObject({ candidate: { name: "Agent" }, save: "pending" });
  });

  test("an invalid step can be undone back to a valid draft", () => {
    const t = setup();
    const { store } = t;
    store.getState().edit((c) => ({ ...c, instructions: "short" }));
    expect(store.getState().save).toBe("invalid");
    store.getState().undo();
    expect(store.getState()).toMatchObject({ issues: [], save: "pending" });
  });

  test(`keeps at most ${HISTORY_LIMIT} steps`, () => {
    const t = setup();
    const { store } = t;
    for (let i = 0; i < HISTORY_LIMIT + 10; i++) {
      store.getState().edit((c) => ({ ...c, name: `Name ${i}` }));
      t.tick(2000);
    }
    let undone = 0;
    while (store.getState().canUndo) {
      store.getState().undo();
      undone++;
    }
    expect(undone).toBe(HISTORY_LIMIT);
  });

  test("remembers when the last save finished", async () => {
    const t = setup();
    const { store } = t;
    expect(store.getState().savedAt).toBeUndefined();
    store.getState().edit((c) => ({ ...c, name: "One" }));
    t.tick(500);
    t.fire();
    await store.getState().flush();
    expect(store.getState().savedAt).toBe(1_000_500);
  });
});
