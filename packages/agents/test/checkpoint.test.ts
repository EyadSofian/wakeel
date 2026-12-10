import { AIMessage } from "@langchain/core/messages";
import { describe, expect, test } from "vitest";
import { runTurn } from "../src/run";
import { calls, harness, spec } from "./fakes";

describe("StoreCheckpointSaver", () => {
  test("keeps the conversation and a paused approval in the store, and lists and deletes a thread", async () => {
    const h = harness();
    h.model("test-main").respond(calls([{ name: "create_lead", args: { name: "Mai" }, id: "call_lead" }]));
    const paused = await runTurn({
      spec: spec(),
      ports: h.ports,
      checkpointer: h.checkpointer,
      threadId: "conv_a",
      input: { kind: "message", text: "سجلني" },
      emit: h.emit,
    });
    expect(paused.status).toBe("waiting_approval");
    expect(h.store.checkpoints.length).toBeGreaterThan(0);
    expect(h.store.stored.some((w) => w.channel === "__interrupt__")).toBe(true);

    const all = [];
    for await (const t of h.checkpointer.list({ configurable: { thread_id: "conv_a" } }, { limit: 2 })) all.push(t);
    expect(all).toHaveLength(2);
    const filtered = [];
    for await (const t of h.checkpointer.list(
      { configurable: { thread_id: "conv_a" } },
      { filter: { source: "nothing-like-this" } },
    ))
      filtered.push(t);
    expect(filtered).toHaveLength(0);
    const before = [];
    for await (const t of h.checkpointer.list(
      { configurable: { thread_id: "conv_a", checkpoint_ns: "" } },
      { before: all[0]?.config },
    ))
      before.push(t);
    expect(before.length).toBeGreaterThan(0);

    h.model("test-main").respond(new AIMessage("تم."));
    const done = await runTurn({
      spec: spec(),
      ports: h.ports,
      checkpointer: h.checkpointer,
      threadId: "conv_a",
      input: { kind: "approval", decisions: [{ callId: "call_lead", decision: "approve" }] },
      emit: h.emit,
    });
    expect(done.status).toBe("completed");
    expect(h.http).toHaveLength(1);

    await h.checkpointer.deleteThread("conv_a");
    expect(h.store.checkpoints).toHaveLength(0);
    expect(h.store.stored).toHaveLength(0);
    expect(await h.checkpointer.getTuple({ configurable: { thread_id: "conv_a" } })).toBeUndefined();
  });

  test("needs a thread id", async () => {
    const h = harness();
    await expect(h.checkpointer.getTuple({ configurable: {} })).rejects.toThrow("thread_id");
    await expect(h.checkpointer.putWrites({ configurable: { thread_id: "t" } }, [], "task")).rejects.toThrow(
      "checkpoint_id",
    );
  });

  test("keeps the first regular write and replaces special ones", async () => {
    const h = harness();
    const base = {
      threadId: "t",
      ns: "",
      checkpointId: "c1",
      taskId: "task",
      taskPath: "",
      channel: "messages",
      valueType: "json",
      value: new Uint8Array([1]),
    };
    await h.store.putWrites([{ ...base, idx: 0 }]);
    await h.store.putWrites([{ ...base, idx: 0, value: new Uint8Array([2]) }]);
    await h.store.putWrites([{ ...base, idx: -3, channel: "__interrupt__" }]);
    await h.store.putWrites([{ ...base, idx: -3, channel: "__interrupt__", value: new Uint8Array([9]) }]);
    expect(h.store.stored.map((w) => [w.idx, w.value[0]])).toEqual([
      [0, 1],
      [-3, 9],
    ]);
  });
});
