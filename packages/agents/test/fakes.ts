import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import { AIMessage } from "@langchain/core/messages";
import { fakeModel } from "@langchain/core/testing";
import { type AgentRunEvent, AgentSpec, type AgentSpecInput, type Json, newId } from "@wakeel/contracts";
import { memoryCheckpointStore, StoreCheckpointSaver } from "../src/checkpoint";
import type { AgentPorts, HttpRequest, KnowledgeHit } from "../src/ports";

/** A fixed clock that moves 100 ms each time it is read, so durations are deterministic. */
export function fakeClock(start = "2026-12-10T10:00:00.000Z") {
  let t = new Date(start).getTime();
  return () => {
    t += 100;
    return new Date(t);
  };
}

export const kbId = newId("kb");
export const tableId = newId("tbl");

export function spec(change: Partial<AgentSpecInput> = {}): AgentSpec {
  return AgentSpec.parse({
    specVersion: 1,
    name: "Sales assistant",
    instructions: "Answer questions about engineering courses from the knowledge base and the price table.",
    model: { id: "test-main" },
    knowledge: [{ kbId, name: "courses", description: "Course descriptions and FAQs in Arabic and English." }],
    tools: [
      { kind: "table", name: "course_prices", description: "Prices of every course per country.", tableId },
      {
        kind: "http",
        name: "create_lead",
        description: "Registers an interested customer in the CRM.",
        method: "POST",
        url: "https://crm.example.com/api/leads",
        input: {
          type: "object",
          properties: { name: { type: "string" }, phone: { type: "string" } },
          required: ["name"],
        },
        approval: "always",
      },
    ],
    ...change,
  });
}

export interface Harness {
  ports: AgentPorts;
  models: Map<string, ReturnType<typeof fakeModel>>;
  /** The fake model for a registry id, created on first use. */
  model(id: string): ReturnType<typeof fakeModel>;
  events: AgentRunEvent[];
  emit: (e: AgentRunEvent) => void;
  /** Our saver over the in-memory store, so every run test also exercises the saver. */
  checkpointer: StoreCheckpointSaver;
  store: ReturnType<typeof memoryCheckpointStore>;
  searches: { kbId: string; query: string }[];
  http: HttpRequest[];
  tableCalls: Json[];
  handoffs: { reason: string; summary: string }[];
}

/** Ports in memory. `models` holds one fake model per registry id; queue responses on it. */
export function harness(opts: { hits?: KnowledgeHit[]; httpStatus?: number } = {}): Harness {
  const models = new Map<string, ReturnType<typeof fakeModel>>();
  const model = (id: string) => {
    let m = models.get(id);
    if (!m) {
      m = fakeModel();
      models.set(id, m);
    }
    return m;
  };
  const store = memoryCheckpointStore();
  const h: Harness = {
    models,
    model,
    events: [],
    emit: (e) => h.events.push(e),
    store,
    checkpointer: new StoreCheckpointSaver(store),
    searches: [],
    http: [],
    tableCalls: [],
    handoffs: [],
    ports: {
      chatModel: async (spec) => model(spec.id) as unknown as BaseChatModel,
      knowledge: {
        search: async ({ kbId: id, query }) => {
          h.searches.push({ kbId: id, query });
          return opts.hits ?? [{ text: "كورس Revit مدته 40 ساعة.", source: "revit.pdf", score: 0.9 }];
        },
      },
      tables: {
        describe: async () => ({
          name: "prices",
          columns: [
            { name: "code", type: "text" },
            { name: "priceEG", type: "number" },
          ],
        }),
        execute: async (call) => {
          h.tableCalls.push(call as unknown as Json);
          return { rows: [{ code: "861", priceEG: 4500 }] };
        },
      },
      http: {
        send: async (request) => {
          h.http.push(request);
          return { status: opts.httpStatus ?? 201, body: { id: "lead_1" } };
        },
      },
      mcp: { list: async () => [], call: async () => ({ content: [] }) },
      code: { run: async () => null },
      handoff: async ({ reason, summary }) => {
        h.handoffs.push({ reason, summary });
      },
      now: fakeClock(),
    },
  };
  // Pre-create so tests can queue before the run asks for them.
  model("test-main");
  return h;
}

/** A model message that only calls tools, as most providers send it (no text). */
export function calls(list: { name: string; args: Record<string, unknown>; id: string }[]): AIMessage {
  return new AIMessage({ content: "", tool_calls: list.map((c) => ({ ...c, type: "tool_call" as const })) });
}

export const types = (events: AgentRunEvent[]) => events.map((e) => e.type);
