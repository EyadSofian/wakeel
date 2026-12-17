import { ToolMessage } from "@langchain/core/messages";
import { AgentSpec, AppError, type Json } from "@wakeel/contracts";
import { describe, expect, test } from "vitest";
import type { CrmPort } from "../src/ports";
import { compileTools, expandedNames } from "../src/tools";
import { harness, spec } from "./fakes";

const signal = new AbortController().signal;

async function call(tools: Awaited<ReturnType<typeof compileTools>>, name: string, args: Record<string, unknown>) {
  const t = tools.get(name);
  if (!t) throw new Error(`no tool ${name}`);
  const id = `call_${name}`;
  const out = await t.langchain.invoke(
    { id, name, args, type: "tool_call" },
    {
      toolCall: { id, name, args },
      configurable: { thread_id: "conv_1" },
      signal,
    },
  );
  return ToolMessage.isInstance(out) ? String(out.content) : String(out);
}

const agent = (actions?: string[]) =>
  AgentSpec.parse({
    ...spec(),
    knowledge: [],
    tools: [
      {
        kind: "crm",
        name: "crm",
        description: "Keeps the sales record of the customer in this chat.",
        ...(actions ? { actions } : {}),
      },
    ],
  });

function fakeCrm() {
  const seen: { method: string; input: Record<string, unknown> }[] = [];
  const crm: CrmPort = {
    findDeals: async () => (
      seen.push({ method: "findDeals", input: {} }), [{ id: "deal_1", title: "Revit", stage: "New" }] as Json
    ),
    createDeal: async (i) => (seen.push({ method: "createDeal", input: i }), { id: "deal_2" }),
    moveStage: async (i) => (seen.push({ method: "moveStage", input: i }), { ok: true }),
    setNextStep: async (i) => (seen.push({ method: "setNextStep", input: i }), { ok: true }),
    addNote: async (i) => (seen.push({ method: "addNote", input: i }), { ok: true }),
    createTask: async (i) => (seen.push({ method: "createTask", input: i }), { id: "task_1" }),
  };
  return { crm, seen };
}

describe("CRM tools", () => {
  test("one tool per action, named after the declared tool", async () => {
    const h = harness();
    const tools = await compileTools(agent(), h.ports, signal);
    expect([...tools.keys()].sort()).toEqual(
      [
        "crm_add_note",
        "crm_create_deal",
        "crm_create_task",
        "crm_find_deals",
        "crm_move_stage",
        "crm_set_next_step",
      ].sort(),
    );
    expect(tools.get("crm_find_deals")?.writes).toBe(false);
    expect(tools.get("crm_create_deal")?.writes).toBe(true);
    expect(expandedNames(agent().tools[0] as never, tools)).toHaveLength(6);
  });

  test("only the allowed actions exist", async () => {
    const tools = await compileTools(agent(["find_deals", "add_note"]), harness().ports, signal);
    expect([...tools.keys()].sort()).toEqual(["crm_add_note", "crm_find_deals"]);
  });

  test("the spec refuses a name that clashes with an expanded tool name", () => {
    const clash = AgentSpec.safeParse({
      ...spec(),
      tools: [
        { kind: "crm", name: "crm", description: "Keeps the sales record of the customer." },
        { kind: "handoff", name: "crm_add_note", description: "Passes the chat to a person when asked." },
      ],
    });
    expect(clash.success).toBe(false);
  });

  test("a value is turned into minor units of its currency; a value needs a currency", async () => {
    const h = harness();
    const { crm, seen } = fakeCrm();
    h.ports.crm = crm;
    const tools = await compileTools(agent(), h.ports, signal);
    await call(tools, "crm_create_deal", {
      title: "دبلومة Revit",
      value: 4500.5,
      currency: "EGP",
      nextStep: "Send the quote",
    });
    expect(seen[0]).toMatchObject({
      method: "createDeal",
      input: { title: "دبلومة Revit", value: { amountMinor: 450_050, currency: "EGP" }, nextStep: "Send the quote" },
    });
    await call(tools, "crm_create_deal", { title: "Dinar deal", value: 1.5, currency: "KWD" });
    expect(seen[1]?.input["value"]).toEqual({ amountMinor: 1500, currency: "KWD" });
    const bad = JSON.parse(await call(tools, "crm_create_deal", { title: "x", value: 10 }));
    expect(bad).toMatchObject({ error: "That currency is not supported" });
    expect(seen).toHaveLength(2);
  });

  test("the model cannot pass a contact: an unknown field is refused", async () => {
    const h = harness();
    const { crm, seen } = fakeCrm();
    h.ports.crm = crm;
    const tools = await compileTools(agent(), h.ports, signal);
    const out = await call(tools, "crm_create_deal", { title: "Deal", contactId: "ct_other" });
    expect(seen.map((s) => s.input["contactId"])).not.toContain("ct_other");
    expect(typeof out).toBe("string");
  });

  test("each action reaches its port method with its input", async () => {
    const h = harness();
    const { crm, seen } = fakeCrm();
    h.ports.crm = crm;
    const tools = await compileTools(agent(), h.ports, signal);
    expect(JSON.parse(await call(tools, "crm_find_deals", {}))).toEqual([
      { id: "deal_1", title: "Revit", stage: "New" },
    ]);
    await call(tools, "crm_move_stage", { dealId: "deal_1", stage: "Qualified" });
    await call(tools, "crm_set_next_step", {
      dealId: "deal_1",
      nextStep: "Call on Sunday",
      dueAt: "2026-12-20T09:00:00Z",
    });
    await call(tools, "crm_add_note", { dealId: "deal_1", body: "Asked for a group discount" });
    await call(tools, "crm_create_task", { title: "Call Mai", dealId: "deal_1", type: "call" });
    expect(seen.map((s) => s.method)).toEqual(["findDeals", "moveStage", "setNextStep", "addNote", "createTask"]);
    expect(seen[1]?.input).toMatchObject({ dealId: "deal_1", stage: "Qualified" });
    expect(seen[2]?.input).toMatchObject({ nextStep: "Call on Sunday", dueAt: "2026-12-20T09:00:00Z" });
    expect(seen[4]?.input).toMatchObject({ title: "Call Mai", dealId: "deal_1", type: "call" });
  });

  test("a refusal comes back as a value the model can act on", async () => {
    const h = harness();
    const { crm } = fakeCrm();
    crm.moveStage = async () => {
      throw new AppError("deal_stage_requirements", { missing: "value", stage: "Proposal" });
    };
    h.ports.crm = crm;
    const tools = await compileTools(agent(), h.ports, signal);
    const out = JSON.parse(await call(tools, "crm_move_stage", { dealId: "deal_1", stage: "Proposal" }));
    expect(out.error).toBe("The deal is missing something this stage needs");
    expect(out.fix).toContain("value");
  });

  test("without a saved contact every action says so", async () => {
    const h = harness();
    const tools = await compileTools(agent(), h.ports, signal);
    const out = JSON.parse(await call(tools, "crm_find_deals", {}));
    expect(out.error).toBeDefined();
  });
});
