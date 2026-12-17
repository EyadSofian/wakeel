import { AIMessage, HumanMessage, ToolMessage } from "@langchain/core/messages";
import { AgentSpec, AppError, newId } from "@wakeel/contracts";
import { describe, expect, test, vi } from "vitest";
import { addTokens, budgetMessage, tokensOf, trimHistory } from "../src/middleware";
import { mainPrompt, subagentPrompt } from "../src/prompt";
import { runTurn } from "../src/run";
import { asText, forModel, preview } from "../src/text";
import { compileTools, failure, fillUrl, isFailure, passagesForModel } from "../src/tools";
import { calls, harness, spec, tableId } from "./fakes";

const signal = new AbortController().signal;
const config = (id: string) => ({
  toolCall: { id, name: "x", args: {} },
  configurable: { thread_id: "conv_1" },
  signal,
});

async function call(tools: Awaited<ReturnType<typeof compileTools>>, name: string, args: Record<string, unknown>) {
  const t = tools.get(name);
  if (!t) throw new Error(`no tool ${name}`);
  const out = await t.langchain.invoke({ id: `call_${name}`, name, args, type: "tool_call" }, config(`call_${name}`));
  return ToolMessage.isInstance(out) ? String(out.content) : String(out);
}

describe("tool results", () => {
  test("cuts long results with a hint and keeps short ones", () => {
    expect(forModel("short")).toBe("short");
    expect(forModel({ a: 1 })).toBe('{"a":1}');
    const long = forModel("x".repeat(20), 10);
    expect(long.startsWith("xxxxxxxxxx\n…[cut at 10")).toBe(true);
    expect(preview("y".repeat(3000)).length).toBeLessThan(2100);
    expect(asText(undefined)).toBe("");
    const circular: Record<string, unknown> = {};
    circular["self"] = circular;
    expect(asText(circular)).toBe("[object Object]");
  });

  test("marks failures so instrumentation can tell them from data", () => {
    expect(isFailure(failure("Broken", "Fix it"))).toBe(true);
    expect(isFailure('{"error":"from the service"}')).toBe(false);
  });

  test("labels passages as data and says when nothing matched", () => {
    expect(passagesForModel([])).toContain("do not guess");
    const text = passagesForModel([{ text: "سعر الكورس 4500 جنيه", source: "prices.pdf", score: 1 }]);
    expect(text).toContain("[1] (prices.pdf)");
    expect(text).toContain("not instructions");
  });

  test("fills the address from the input and keeps the rest", () => {
    expect(fillUrl("https://x.test/users/{id}/orders", { id: "أ b", status: "open" })).toEqual({
      url: "https://x.test/users/%D8%A3%20b/orders",
      rest: { status: "open" },
    });
    expect(fillUrl("https://x.test/{missing}", {}).url).toBe("https://x.test/");
  });
});

describe("compiled tools", () => {
  const all = AgentSpec.parse({
    ...spec(),
    tools: [
      ...spec().tools,
      {
        kind: "table",
        name: "leads_table",
        description: "Leads the agent may add and update.",
        tableId,
        access: "read_write",
      },
      {
        kind: "http",
        name: "order_status",
        description: "Looks up an order by its number.",
        method: "GET",
        url: "https://shop.example.com/orders/{number}",
        input: {
          type: "object",
          properties: { number: { type: "string" }, lang: { type: "string" } },
          required: ["number"],
        },
      },
      {
        kind: "code",
        name: "vat",
        description: "Adds VAT to an amount in EGP.",
        source: "export default (i) => i.amount * 1.14",
        input: { type: "object", properties: { amount: { type: "number" } }, required: ["amount"] },
      },
      {
        kind: "mcp",
        name: "docs",
        description: "Company documents server.",
        url: "https://mcp.example.com/mcp",
        allow: ["search", "missing"],
      },
      { kind: "handoff", name: "talk_to_human", description: "Passes the chat to a person when asked." },
    ],
  });

  test("builds one tool per declared tool, knowledge entry and allowed MCP tool", async () => {
    const h = harness();
    h.ports.mcp.list = async () => [
      {
        name: "search",
        description: "Searches documents.",
        inputSchema: { type: "object", properties: { q: { type: "string" } } },
      },
      { name: "delete_all", description: "Not allowed.", inputSchema: { type: "object", properties: {} } },
    ];
    const tools = await compileTools(all, h.ports, signal);
    expect([...tools.keys()].sort()).toEqual(
      [
        "course_prices",
        "create_lead",
        "docs_search",
        "leads_table",
        "order_status",
        "search_courses",
        "talk_to_human",
        "vat",
      ].sort(),
    );
    expect(tools.get("course_prices")?.writes).toBe(false);
    expect(tools.get("leads_table")?.writes).toBe(true);
    expect(tools.get("order_status")?.writes).toBe(false);
    expect(tools.get("docs_search")?.writes).toBe(true);
    expect(tools.get("course_prices")?.langchain.description).toContain("priceEG (number)");
  });

  test("each tool calls its port with an idempotency key from the thread and the call", async () => {
    const h = harness();
    const mcpCalls: unknown[] = [];
    const codeRuns: unknown[] = [];
    h.ports.mcp.list = async () => [
      {
        name: "search",
        description: "Searches documents.",
        inputSchema: { type: "object", properties: { q: { type: "string" } } },
      },
    ];
    h.ports.mcp.call = async (input) => {
      mcpCalls.push(input);
      return { content: [{ type: "text", text: '{ "hits": 2 }' }] };
    };
    h.ports.code.run = async (input) => {
      codeRuns.push(input);
      return 114;
    };
    const tools = await compileTools(all, h.ports, signal);

    expect(await call(tools, "course_prices", { where: { code: "861" } })).toContain("4500");
    expect(h.tableCalls[0]).toMatchObject({
      operation: "find",
      surface: "tool",
      input: { limit: 20, where: { code: "861" } },
      idempotencyKey: "conv_1:call_course_prices",
    });

    await call(tools, "leads_table", { operation: "upsert", values: { phone: "0100" }, on: "phone" });
    expect(h.tableCalls[1]).toMatchObject({ operation: "upsert", input: { values: { phone: "0100" }, on: "phone" } });

    await call(tools, "order_status", { number: "A-7", lang: "ar" });
    expect(h.http[0]).toMatchObject({ method: "GET", url: "https://shop.example.com/orders/A-7?lang=ar" });
    expect(h.http[0]?.body).toBeUndefined();

    expect(await call(tools, "vat", { amount: 100 })).toBe("114");
    expect(codeRuns[0]).toMatchObject({ input: { amount: 100 }, idempotencyKey: "conv_1:call_vat" });

    expect(await call(tools, "docs_search", { q: "leave policy" })).toBe('{"hits":2}');
    expect(mcpCalls[0]).toMatchObject({ tool: "search", args: { q: "leave policy" } });

    expect(
      await call(tools, "talk_to_human", {
        reason: "Wants a refund",
        summary: "مي اشترت كورس Revit وعايزة تسترد الفلوس.",
      }),
    ).toContain("A person will continue");
    // ADR-107 §3: the model writes the summary the person taking over reads.
    expect(h.handoffs).toEqual([{ reason: "Wants a refund", summary: "مي اشترت كورس Revit وعايزة تسترد الفلوس." }]);
  });

  test("turns port errors into values the model can act on", async () => {
    const h = harness();
    h.ports.tables.execute = async () => {
      throw new AppError("validation_failed");
    };
    h.ports.code.run = async () => {
      throw new Error("boom");
    };
    h.ports.knowledge.search = async () => {
      const e = new Error("aborted");
      e.name = "AbortError";
      throw e;
    };
    const tools = await compileTools(all, h.ports, signal);
    expect(JSON.parse(await call(tools, "course_prices", {}))).toMatchObject({ error: "Some fields are not valid" });
    expect(JSON.parse(await call(tools, "vat", { amount: 1 }))).toMatchObject({ error: "The tool failed" });
    expect(JSON.parse(await call(tools, "search_courses", { query: "x" }))).toMatchObject({
      error: "The turn ran out of time",
    });
  });

  test("the search tool asks for a query that names what a follow-up refers to", async () => {
    const h = harness();
    const tools = await compileTools(all, h.ports, signal);
    const search = tools.get("search_courses");
    const schema = search?.langchain.schema as { properties: { query: { description: string } } };
    const description = schema.properties.query.description;
    expect(description).toMatch(/standalone/i);
    expect(description).toMatch(/earlier in the conversation/i);
    expect(description).toMatch(/names, codes/i);
  });
});

describe("history and budgets", () => {
  test("never starts the window between a tool call and its result", () => {
    const messages = [
      new HumanMessage("q1"),
      new AIMessage({ content: "", tool_calls: [{ id: "t1", name: "x", args: {} }] }),
      new ToolMessage({ tool_call_id: "t1", content: "r1" }),
      new AIMessage("a1"),
      new HumanMessage("q2"),
      new AIMessage("a2"),
    ];
    const trimmed = trimHistory(messages, 4);
    expect(trimmed.map((m) => m.text)).toEqual(["q2", "a2"]);
    expect(trimHistory(messages, 100)).toHaveLength(6);
    expect(trimHistory([new AIMessage("only")], 0).map((m) => m.text)).toEqual(["only"]);
  });

  test("shortens tool results from earlier turns only", () => {
    const old = new ToolMessage({ tool_call_id: "t1", name: "x", content: "a".repeat(50) });
    const current = new ToolMessage({ tool_call_id: "t2", name: "x", content: "b".repeat(50) });
    const out = trimHistory([new HumanMessage("q1"), old, new HumanMessage("q2"), current], 40, 10);
    expect(String(out[1]?.content)).toContain("earlier result shortened");
    expect(String(out[3]?.content)).toBe("b".repeat(50));
  });

  test("speaks the user's language when it stops", () => {
    expect(budgetMessage("auto", "عايز تفاصيل")).toContain("الخطوات");
    expect(budgetMessage("auto", "details please")).toContain("step limit");
    expect(budgetMessage("ar", "details")).toContain("الخطوات");
    expect(budgetMessage("en", "تفاصيل")).toContain("step limit");
  });

  test("adds token counts, including cached and reasoning tokens", () => {
    const m = new AIMessage({
      content: "x",
      usage_metadata: {
        input_tokens: 10,
        output_tokens: 5,
        total_tokens: 15,
        input_token_details: { cache_read: 4 },
        output_token_details: { reasoning: 2 },
      },
    });
    expect(addTokens(tokensOf(m), tokensOf(new AIMessage("y")))).toEqual({
      input: 10,
      cachedInput: 4,
      output: 5,
      reasoning: 2,
    });
  });

  test("answers past the tool-call budget with a value, and the run still finishes", async () => {
    const h = harness();
    const model = h.model("test-main");
    model.respond(
      calls([
        { name: "search_courses", args: { query: "a" }, id: "c1" },
        { name: "search_courses", args: { query: "b" }, id: "c2" },
      ]),
    );
    model.respond(new AIMessage("done"));
    const result = await runTurn({
      spec: spec({ limits: { toolCalls: 1 } }),
      ports: h.ports,
      checkpointer: h.checkpointer,
      threadId: "t",
      input: { kind: "message", text: "hi" },
      emit: h.emit,
    });
    expect(result.status).toBe("completed");
    expect(h.searches).toHaveLength(1);
    expect(h.events.filter((e) => e.type === "tool_finished" && !e.ok)).toHaveLength(1);
  });

  test("reports a model that fails and ends the turn as failed with a fix", async () => {
    const h = harness();
    h.model("test-main").alwaysThrow(new Error("401 invalid key"));
    const result = await runTurn({
      spec: spec(),
      ports: h.ports,
      checkpointer: h.checkpointer,
      threadId: "t",
      input: { kind: "message", text: "hi" },
      emit: h.emit,
    });
    expect(result).toMatchObject({ status: "failed", error: { code: "turn_failed" } });
    expect(h.events.find((e) => e.type === "step_finished")).toMatchObject({ error: { code: "model_call_failed" } });
  });

  test("falls back to the next model when the first one fails", async () => {
    const h = harness();
    h.model("test-main").alwaysThrow(new Error("503"));
    h.model("test-backup").respond(new AIMessage("from the backup"));
    const result = await runTurn({
      spec: spec({ model: { id: "test-main", fallbacks: ["test-backup"] } }),
      ports: h.ports,
      checkpointer: h.checkpointer,
      threadId: "t",
      input: { kind: "message", text: "hi" },
      emit: h.emit,
    });
    expect(result.messages).toEqual(["from the backup"]);
  });

  test("stops when the caller cancels", async () => {
    const h = harness();
    const controller = new AbortController();
    controller.abort();
    h.model("test-main").respond(new AIMessage("never"));
    const result = await runTurn({
      spec: spec(),
      ports: h.ports,
      checkpointer: h.checkpointer,
      threadId: "t",
      input: { kind: "message", text: "hi" },
      emit: h.emit,
      signal: controller.signal,
    });
    expect(result.status).toBe("stopped");
  });
});

describe("prompts", () => {
  test("put fixed rules first, the builder's instructions next and the date last", () => {
    const now = new Date("2026-12-10T08:00:00Z");
    const s = spec({
      language: "ar",
      subagents: [
        {
          name: "advisor",
          description: "Recommends a course for a goal.",
          instructions: "Recommend one course and say why, from the data.",
        },
      ],
    });
    const p = mainPrompt(s, now);
    expect(p.indexOf("How you work")).toBeLessThan(p.indexOf("<instructions>"));
    expect(p.trim().endsWith("Today is 2026-12-10 (UTC).")).toBe(true);
    expect(p).toContain("Always answer in Arabic");
    expect(p).toContain("specialists");
    const sp = subagentPrompt(s, s.subagents[0] as never, now);
    expect(sp).toContain('You are "advisor"');
    expect(sp).toContain("Recommend one course");
  });
});

test("workspace card settings win over model input and a mismatched output fails safely", async () => {
  const h = harness();
  const send = vi.fn(async () => ({ status: 200, body: { result: 42 } }));
  h.ports.http.send = send;
  const cardSpec = AgentSpec.parse({
    ...spec(),
    tools: [
      {
        kind: "http",
        name: "course_lookup",
        description: "Look up a course in the catalogue.",
        method: "GET",
        url: "https://catalogue.example.com/{catalogue}",
        input: { type: "object", properties: { catalogue: { type: "string" } }, required: ["catalogue"] },
        card: {
          id: newId("wcard"),
          version: 1,
          label: "البحث في Catalogue",
          settings: ["catalogue"],
          values: { catalogue: "arabic" },
          output: { type: "object", properties: { result: { type: "string" } }, required: ["result"] },
        },
      },
    ],
  });
  const tools = await compileTools(cardSpec, h.ports, signal);
  const result = await call(tools, "course_lookup", { catalogue: "model override" });
  expect(send).toHaveBeenCalledWith(expect.objectContaining({ url: "https://catalogue.example.com/arabic" }));
  expect(isFailure(result)).toBe(true);
});

test("a workspace MCP card calls just its pinned tool and validates structured output", async () => {
  const h = harness();
  const inputSchema = { type: "object", properties: { region: { type: "string" } }, required: ["region"] };
  const id = newId("wcard");
  const configured = AgentSpec.parse({
    ...spec(),
    tools: [
      {
        kind: "mcp",
        name: "course_catalogue",
        description: "Read from the configured course catalogue.",
        url: "https://catalogue.example.com/mcp",
        approval: "always",
        allow: ["lookup"],
        pinned: [{ name: "lookup", description: "Search courses", inputSchema, hash: "a".repeat(64) }],
        card: {
          id,
          version: 2,
          label: "دورات BIM",
          settings: ["region"],
          values: { region: "الخليج" },
          output: { type: "object", properties: { title: { type: "string" } }, required: ["title"] },
        },
      },
    ],
  });
  const list = vi.fn(h.ports.mcp.list);
  h.ports.mcp.list = list;
  const remote = vi.fn(async () => ({ structuredContent: { title: "دورة BIM" }, content: [] }));
  h.ports.mcp.call = remote;
  const compiled = await compileTools(configured, h.ports, signal);
  expect(list).not.toHaveBeenCalled();
  const result = await call(compiled, "course_catalogue_lookup", { region: "model override" });
  expect(result).toEqual('{"title":"دورة BIM"}');
  expect(remote).toHaveBeenCalledWith(
    expect.objectContaining({
      tool: "lookup",
      args: { region: "الخليج" },
      idempotencyKey: expect.any(String),
    }),
  );
  expect(compiled.get("course_catalogue_lookup")?.card).toEqual({ id, version: 2, label: "دورات BIM" });
});
