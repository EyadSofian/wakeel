/**
 * Fahd's eval over the Bridge API, against a deployed test agent built from `fahd-eval.agent.json`
 * (its hand-over calls nothing). It measures what customers feel (time to the first reply text and to
 * the end of the turn, through the real worker, egress, knowledge and streaming) and grades every
 * reply with the same rules as the local run.
 *
 *   FAHD_EVAL_API_URL=https://<platform> FAHD_EVAL_BRIDGE_KEY=wk_bridge_… \
 *     pnpm tsx tools/pilot/engosoft/fahd/evals/bridge.ts run [--case <name>]
 *
 * The Bridge does not show tool calls or tokens, so a plain run grades each hand-over's department
 * from its closing line only. To grade the hand-over fields and price the run, export the run events
 * of the listed turns (`agent_events`, query printed at the end) to JSON and re-grade:
 *
 *   pnpm tsx tools/pilot/engosoft/fahd/evals/bridge.ts regrade --report <eval-bridge-….json> --events <events.json>
 *
 * Reports go to docs/pilot/engosoft/private/fahd/reports/. The bridge key is read from the
 * environment and never printed.
 */
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { AgentRunEvent } from "@wakeel/contracts";
import { CASES, type Customer, type EvalCase } from "./cases";
import { grade, type HandOverCall, handOversFromReply } from "./grade";
import { type CaseResult, costOf, type Summary, summarise, type TurnMetrics, writeReport } from "./report";

const ROOT = resolve(fileURLToPath(new URL("../../../../..", import.meta.url)));
const REPORTS = join(ROOT, "docs/pilot/engosoft/private/fahd/reports");

/** One server-sent event of the Bridge stream: `event: <type>` and `data: <BridgeEvent JSON>`. */
export interface SseEvent {
  type: string;
  data: Record<string, unknown>;
}

/** Splits an SSE body into events; keeps an unfinished tail for the next chunk. */
export function parseSse(buffer: string): { events: SseEvent[]; rest: string } {
  const blocks = buffer.split(/\r?\n\r?\n/);
  const rest = blocks.pop() ?? "";
  const events: SseEvent[] = [];
  for (const block of blocks) {
    let type = "message";
    const data: string[] = [];
    for (const line of block.split(/\r?\n/)) {
      if (line.startsWith("event:")) type = line.slice(6).trim();
      else if (line.startsWith("data:")) data.push(line.slice(5).trimStart());
    }
    if (data.length === 0) continue;
    try {
      events.push({ type, data: JSON.parse(data.join("\n")) as Record<string, unknown> });
    } catch {
      // A keep-alive or a frame we do not read.
    }
  }
  return { events, rest };
}

/** Sends one message and yields the turn's events as they arrive; ends after `turn.completed`. */
export type BridgeSend = (
  externalConversationId: string,
  body: Record<string, unknown>,
  idempotencyKey: string,
) => AsyncIterable<SseEvent>;

export function bridgeSender(apiUrl: string, key: string, fetchImpl: typeof fetch = fetch): BridgeSend {
  const api = apiUrl.replace(/\/+$/, "");
  return async function* send(ext, body, idempotencyKey) {
    const res = await fetchImpl(`${api}/v1/bridge/conversations/${encodeURIComponent(ext)}/messages`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${key}`,
        accept: "text/event-stream",
        "content-type": "application/json",
        "idempotency-key": idempotencyKey,
      },
      body: JSON.stringify(body),
    });
    if (!res.ok || !res.body) throw new Error(`Bridge answered ${res.status}`);
    const decoder = new TextDecoder();
    let buffer = "";
    for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
      buffer += decoder.decode(chunk, { stream: true });
      const { events, rest } = parseSse(buffer);
      buffer = rest;
      for (const e of events) {
        yield e;
        if (e.type === "turn.completed") return;
      }
    }
  };
}

function messageText(e: SseEvent): string {
  const payload = (
    (e.data["data"] as Record<string, unknown> | undefined)?.["message"] as Record<string, unknown> | undefined
  )?.["payload"] as Record<string, unknown> | undefined;
  if (!payload) return "";
  if (typeof payload["text"] === "string") return payload["text"];
  return `[${String(payload["type"] ?? "message")}]`;
}

export interface BridgeTurn {
  turnId: string | null;
  status: string | null;
}

/** Runs one case over the Bridge; `runId` keeps conversations of different runs apart. */
export async function runCaseOverBridge(
  c: EvalCase,
  deps: { send: BridgeSend; clock(): number; runId: string },
): Promise<CaseResult & { bridgeTurns: BridgeTurn[] }> {
  const ext = `fahd-eval-${deps.runId}-${c.name}`;
  const userId = `fahd-eval-${deps.runId}-${c.name}`;
  const user = bridgeUser(c.customer);
  const turns: CaseResult["turns"] = [];
  const bridgeTurns: BridgeTurn[] = [];
  for (const [i, turn] of c.turns.entries()) {
    const started = deps.clock();
    let firstText: number | null = null;
    const replies: string[] = [];
    let turnId: string | null = null;
    let status: string | null = null;
    let error: string | undefined;
    try {
      const body = { userId, user, message: { type: "text", text: turn.user } };
      for await (const e of deps.send(ext, body, `${ext}-${i}`)) {
        turnId ??= typeof e.data["turnId"] === "string" ? e.data["turnId"] : null;
        if (e.type === "message.delta" && firstText === null) {
          const text = (e.data["data"] as Record<string, unknown> | undefined)?.["text"];
          if (typeof text === "string" && text.trim()) firstText = deps.clock();
        }
        if (e.type === "message.created") replies.push(messageText(e));
        if (e.type === "error")
          error = String((e.data["data"] as Record<string, unknown> | undefined)?.["code"] ?? "error");
        if (e.type === "turn.completed")
          status = String((e.data["data"] as Record<string, unknown> | undefined)?.["status"] ?? "");
      }
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);
    }
    const reply = replies.join("\n");
    const metrics: TurnMetrics = {
      ms: deps.clock() - started,
      firstTokenMs: firstText === null ? null : firstText - started,
      modelCalls: null,
      toolCalls: [],
      tokens: null,
    };
    if (firstText === null && reply) metrics.firstTokenMs = metrics.ms;
    turns.push({ user: turn.user, reply, handOvers: handOversFromReply(reply), metrics, ...(error ? { error } : {}) });
    bridgeTurns.push({ turnId, status });
  }
  return {
    name: c.name,
    tags: c.tags,
    turns,
    failures: grade(c, turns, { fields: false }),
    costMicroUsd: null,
    bridgeTurns,
  };
}

/** The customer as a channel would send them (ADR-107 shows it to the agent as `<user_context>`). */
export function bridgeUser(customer: Customer): Record<string, unknown> {
  return {
    ...(customer.name ? { name: customer.name } : {}),
    ...(customer.phone ? { phone: customer.phone } : {}),
    attributes: { channel: "eval" },
  };
}

/**
 * Re-grades a Bridge run with the run events of its turns: the real `hand_over` inputs (so course,
 * name, complaint and summary are checked) and the tokens of every model call (so the run is priced).
 */
export function regrade(
  results: readonly (CaseResult & { bridgeTurns: BridgeTurn[] })[],
  events: readonly { turnId: string; event: unknown }[],
  model: string,
  cases: readonly EvalCase[] = CASES,
): CaseResult[] {
  const byTurn = new Map<string, AgentRunEvent[]>();
  for (const row of events) {
    const parsed = AgentRunEvent.safeParse(row.event);
    if (!parsed.success) continue;
    byTurn.set(row.turnId, [...(byTurn.get(row.turnId) ?? []), parsed.data]);
  }
  return results.map((r) => {
    const c = cases.find((x) => x.name === r.name);
    if (!c) throw new Error(`No eval case named "${r.name}"`);
    let complete = true;
    const turns = r.turns.map((t, i) => {
      const id = r.bridgeTurns[i]?.turnId;
      const run = id ? byTurn.get(id) : undefined;
      if (!run) {
        complete = false;
        return t;
      }
      const handOvers: HandOverCall[] = run.flatMap((e) => {
        if (e.type !== "tool_started" || e.tool !== "hand_over") return [];
        try {
          return [JSON.parse(e.input) as HandOverCall];
        } catch {
          return [{ department: "unreadable input" }];
        }
      });
      const steps = run.filter((e) => e.type === "step_finished");
      const tokens = steps.reduce(
        (a, e) => ({
          input: a.input + e.tokens.input,
          cachedInput: a.cachedInput + e.tokens.cachedInput,
          output: a.output + e.tokens.output,
          reasoning: a.reasoning + e.tokens.reasoning,
        }),
        { input: 0, cachedInput: 0, output: 0, reasoning: 0 },
      );
      return {
        ...t,
        handOvers,
        metrics: {
          ...t.metrics,
          modelCalls: steps.length,
          toolCalls: run.flatMap((e) => (e.type === "tool_started" ? [e.tool] : [])),
          tokens,
        },
      };
    });
    const cost = turns.reduce((n, t) => n + (t.metrics.tokens ? costOf(model, t.metrics.tokens) : 0), 0);
    return {
      ...r,
      turns,
      failures: grade(c, turns, { fields: complete }),
      costMicroUsd: complete ? cost : null,
    };
  });
}

async function main(): Promise<void> {
  const [command] = process.argv.slice(2);
  const { values } = parseArgs({
    args: process.argv.slice(3),
    options: {
      case: { type: "string" },
      model: { type: "string", default: "gpt-6.1-terra" },
      reasoning: { type: "string", default: "low" },
      report: { type: "string" },
      events: { type: "string" },
    },
  });
  if (command === "run") {
    const api = process.env["FAHD_EVAL_API_URL"];
    const key = process.env["FAHD_EVAL_BRIDGE_KEY"];
    if (!api || !key) throw new Error("Set FAHD_EVAL_API_URL and FAHD_EVAL_BRIDGE_KEY (the eval agent's bridge key).");
    const send = bridgeSender(api, key);
    const runId = Date.now().toString(36);
    const results = [];
    for (const c of CASES.filter((x) => !values.case || x.name === values.case)) {
      const r = await runCaseOverBridge(c, { send, clock: () => performance.now(), runId });
      results.push(r);
      process.stdout.write(`${r.failures.length === 0 ? "pass" : "FAIL"} ${c.name}\n`);
    }
    const summary = summarise(results, {
      mode: "bridge",
      model: values.model,
      reasoning: values.reasoning,
      fieldsGraded: false,
    });
    const path = writeReport(REPORTS, summary, results);
    const ids = results.flatMap((r) => r.bridgeTurns.flatMap((t) => (t.turnId ? [`'${t.turnId}'`] : [])));
    process.stdout.write(
      `${JSON.stringify(summary, null, 2)}\nreport: ${path}\n\nTo grade hand-over fields and price the run, export:\n  select turn_id as "turnId", event from agent_events where turn_id in (${ids.join(", ")}) order by turn_id, seq;\nas a JSON array, then run: bridge.ts regrade --report ${path.replace(/\.md$/, ".json")} --events <file>\n`,
    );
    return;
  }
  if (command === "regrade") {
    if (!values.report || !values.events) throw new Error("regrade needs --report and --events");
    const prior = JSON.parse(readFileSync(values.report, "utf8")) as {
      summary: Summary;
      results: (CaseResult & { bridgeTurns: BridgeTurn[] })[];
    };
    const events = JSON.parse(readFileSync(values.events, "utf8")) as { turnId: string; event: unknown }[];
    const results = regrade(prior.results, events, prior.summary.model);
    const fieldsGraded = results.every((r) => r.costMicroUsd !== null);
    const { model, reasoning } = prior.summary;
    const summary = summarise(results, { mode: "bridge", model, reasoning, fieldsGraded });
    process.stdout.write(`${JSON.stringify(summary, null, 2)}\nreport: ${writeReport(REPORTS, summary, results)}\n`);
    return;
  }
  throw new Error("Usage: bridge.ts run [--case <name>] | regrade --report <json> --events <json>");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
