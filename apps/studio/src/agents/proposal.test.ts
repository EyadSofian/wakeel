import { AgentSpec, newId } from "@wakeel/contracts/browser";
import { describe, expect, test } from "vitest";
import { mergeProposal, proposedChanges } from "./proposal";

const before = AgentSpec.parse({
  specVersion: 1,
  name: "مساعد خدمة العملاء",
  instructions: "Answer questions about orders, shipping and returns from the help centre.",
  model: { id: "gpt-6.1-terra" },
  knowledge: [{ kbId: newId("kb"), name: "help_center", description: "Shipping and returns policies." }],
  tools: [{ kind: "handoff", name: "talk_to_human", description: "Passes the chat to a person.", approval: "never" }],
});

const after = AgentSpec.parse({
  ...before,
  instructions: "Answer questions about orders, shipping and returns. Reply in Egyptian Arabic, briefly.",
  tools: [
    ...before.tools,
    {
      kind: "http",
      name: "order_status",
      description: "Looks up an order by number.",
      approval: "never",
      method: "GET",
      url: "https://api.example.com/orders",
      headers: {},
      input: { type: "object", properties: {} },
      timeoutMs: 10_000,
    },
  ],
  subagents: [
    {
      name: "refunds",
      description: "Handles refund requests.",
      instructions: "Check the order and the policy, then explain the refund steps.",
      tools: ["order_status"],
      knowledge: ["help_center"],
    },
  ],
  greeting: "أهلًا، أقدر أساعدك في إيه؟",
});

describe("proposedChanges", () => {
  test("lists each added part, the instructions and the other settings, in a stable order", () => {
    const changes = proposedChanges(before, after);
    expect(changes.map((c) => [c.id, c.change])).toEqual([
      ["subagent:refunds", "added"],
      ["tool:order_status", "added"],
      ["instructions", "changed"],
      ["settings", "changed"],
    ]);
    expect(changes.find((c) => c.id === "settings")?.fields).toEqual(["greeting"]);
  });

  test("nothing changed: no items", () => {
    expect(proposedChanges(before, before)).toEqual([]);
  });

  test("a removed part is listed as removed", () => {
    const changes = proposedChanges(after, before);
    expect(changes.filter((c) => c.change === "removed").map((c) => c.id)).toEqual([
      "subagent:refunds",
      "tool:order_status",
    ]);
  });
});

describe("mergeProposal", () => {
  test("accepting everything gives the proposal", () => {
    const all = new Set(proposedChanges(before, after).map((c) => c.id));
    expect(AgentSpec.parse(mergeProposal(before, after, all))).toEqual(after);
  });

  test("accepting nothing gives the original", () => {
    expect(AgentSpec.parse(mergeProposal(before, after, new Set()))).toEqual(before);
  });

  test("a specialist taken without the tool it uses drops the reference, so the spec stays valid", () => {
    const merged = AgentSpec.parse(mergeProposal(before, after, new Set(["subagent:refunds"])));
    expect(merged.tools.map((t) => t.name)).toEqual(["talk_to_human"]);
    expect(merged.subagents[0]?.tools).toEqual([]);
    expect(merged.subagents[0]?.knowledge).toEqual(["help_center"]);
    expect(merged.instructions).toBe(before.instructions);
  });

  test("declining a removal keeps the part", () => {
    const merged = AgentSpec.parse(mergeProposal(after, before, new Set(["tool:order_status"])));
    expect(merged.tools.map((t) => t.name)).toEqual(["talk_to_human"]);
    expect(merged.subagents.map((s) => s.name)).toEqual(["refunds"]);
    expect(merged.subagents[0]?.tools).toEqual([]);
  });
});
