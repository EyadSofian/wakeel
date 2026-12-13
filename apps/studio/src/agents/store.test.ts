import { AgentSpec } from "@wakeel/contracts/browser";
import { ApiError } from "@wakeel/web/api";
import { describe, expect, test } from "vitest";
import { createAgentStore } from "./store";

const spec = AgentSpec.parse({
  specVersion: 1,
  name: "Agent",
  instructions: "Answer questions clearly and briefly.",
  model: { id: "gpt-6.1-terra" },
});
const view = { botId: "bot_1", rev: 3, spec, updatedAt: "", publishedVersionId: null, issues: [] };

function manualTimers() {
  const pending: (() => void)[] = [];
  return {
    timers: { setTimeout: (fn: () => void) => pending.push(fn), clearTimeout: () => pending.splice(0) },
    fire: () => {
      for (const fn of pending.splice(0)) fn();
    },
  };
}

describe("agent store", () => {
  test("saves a valid edit after the delay, with the revision it was based on", async () => {
    const t = manualTimers();
    const saves: [number, string][] = [];
    const store = createAgentStore(view, {
      save: async (rev, s) => {
        saves.push([rev, s.greeting]);
        return { rev: rev + 1, spec: s };
      },
      reload: async () => view,
      timers: t.timers,
    });
    store.getState().edit((c) => ({ ...c, greeting: "أهلاً" }));
    expect(store.getState().save).toBe("pending");
    expect(store.getState().spec.greeting).toBe("أهلاً");
    t.fire();
    await store.getState().flush();
    expect(saves).toEqual([[3, "أهلاً"]]);
    expect(store.getState()).toMatchObject({ rev: 4, save: "saved" });
  });

  test("keeps an invalid edit local with its issues and does not save it", async () => {
    const t = manualTimers();
    let saved = 0;
    const store = createAgentStore(view, {
      save: async (rev, s) => {
        saved++;
        return { rev, spec: s };
      },
      reload: async () => view,
      timers: t.timers,
    });
    store.getState().edit((c) => ({ ...c, instructions: "short" }));
    expect(store.getState().save).toBe("invalid");
    expect(store.getState().issues[0]?.path).toBe("instructions");
    expect(store.getState().spec.instructions).toBe(spec.instructions);
    await store.getState().flush();
    expect(saved).toBe(0);
  });

  test("reloads and says so when another tab saved first", async () => {
    const t = manualTimers();
    const fresh = { ...view, rev: 9, spec: { ...spec, name: "Changed elsewhere" } };
    const conflict = new ApiError({
      type: "about:blank",
      title: "Conflict",
      status: 409,
      code: "revision_conflict",
      fix: "",
      requestId: "",
    });
    const store = createAgentStore(view, {
      save: async () => {
        throw conflict;
      },
      reload: async () => fresh,
      timers: t.timers,
    });
    store.getState().edit((c) => ({ ...c, greeting: "x" }));
    await store.getState().flush();
    expect(store.getState()).toMatchObject({
      rev: 9,
      conflict: true,
      save: "saved",
      spec: { name: "Changed elsewhere" },
    });
    store.getState().dismissConflict();
    expect(store.getState().conflict).toBe(false);
  });

  test("shows a save failure, and takes the Architect's draft as the new base", async () => {
    const t = manualTimers();
    const store = createAgentStore(view, {
      save: async () => {
        throw new Error("offline");
      },
      reload: async () => view,
      timers: t.timers,
    });
    store.getState().edit((c) => ({ ...c, greeting: "x" }));
    await store.getState().flush();
    expect(store.getState().save).toEqual({ error: "The draft could not be saved" });
    store.getState().replace({ rev: 12, spec: { ...spec, name: "Drafted" } });
    expect(store.getState()).toMatchObject({ rev: 12, save: "saved", spec: { name: "Drafted" } });
    store.getState().setPublished("ver_1");
    store.getState().select({ kind: "tool", name: "x" });
    expect(store.getState()).toMatchObject({ publishedVersionId: "ver_1", selection: { kind: "tool", name: "x" } });
  });
});
