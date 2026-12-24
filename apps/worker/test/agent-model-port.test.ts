import { describe, expect, test } from "vitest";
import { type AgentPortDeps, agentPorts } from "../src/agent/ports";

/** ADR-131 §3: customers' conversations keep the agent's instructions cached for 12 hours. */

async function asked(mode: "live" | "emulator" | "eval") {
  const requests: Record<string, unknown>[] = [];
  const deps = {
    llm: {
      chatModel: async (request: Record<string, unknown>) => {
        requests.push(request);
        return {} as never;
      },
    },
  } as unknown as AgentPortDeps;
  const ports = agentPorts(deps, {
    workspaceId: "ws_1",
    botId: "bot_1",
    conversationId: "conv_1",
    turnId: "turn_1",
    epoch: 1,
    mode,
  });
  await ports.chatModel({ id: "gpt-6.1-terra", reasoning: "low", fallbacks: [] }, "agent");
  return requests[0];
}

describe("the worker's model port", () => {
  test("asks for the 12-hour cache in live conversations only", async () => {
    expect(await asked("live")).toMatchObject({ model: "gpt-6.1-terra", promptCache: "12h" });
    expect(await asked("emulator")).not.toHaveProperty("promptCache");
    expect(await asked("eval")).not.toHaveProperty("promptCache");
  });
});
