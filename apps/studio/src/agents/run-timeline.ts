import { AGENT_MAIN, type AgentRunEvent, type RunError, type RunTokens } from "@wakeel/contracts/browser";
import type { LocaleContextValue } from "../i18n";

type Translate = LocaleContextValue["t"];

/**
 * A run as rows for the timeline (ADR-079 §3 "Runs"): one row per model step, tool call, knowledge
 * search, approval and message, placed on the run's time axis. Started-but-unfinished steps are
 * `running`, so the same function draws a live run and a stored one.
 */

export type RowKind = "step" | "tool" | "retrieval" | "approval" | "message";

export interface TimelineRow {
  key: string;
  kind: RowKind;
  /** `main` or a specialist's name. */
  agent: string;
  label: string;
  /** Milliseconds from the start of the run. */
  startMs: number;
  /** Duration; undefined while running. */
  ms: number | undefined;
  status: "running" | "ok" | "error";
  detail: string;
  input?: string;
  output?: string;
  error?: RunError;
  tokens?: RunTokens;
}

export interface TimelineSummary {
  status: "running" | "completed" | "waiting_approval" | "stopped" | "failed";
  ms: number | undefined;
  tokens: RunTokens | undefined;
  error: RunError | undefined;
  modelCalls: number;
  toolCalls: number;
}

const time = (iso: string) => Date.parse(iso);

/** A duration in the reader's language: milliseconds under a second, then seconds (one decimal under ten). */
export function fmtMs(ms: number | undefined, t: Translate, locale: string): string {
  if (ms === undefined) return "…";
  if (ms < 1000) return t("build.duration.ms", { n: new Intl.NumberFormat(locale).format(ms) });
  const digits = ms < 10_000 ? 1 : 0;
  const seconds = new Intl.NumberFormat(locale, { minimumFractionDigits: digits, maximumFractionDigits: digits });
  return t("build.duration.s", { n: seconds.format(ms / 1000) });
}

/**
 * The rows and summary of a run. Labels and details are written with `t`; tool, knowledge and
 * specialist names and model ids are the builder's own and stay as they are.
 */
export function timeline(
  events: readonly AgentRunEvent[],
  t: Translate,
  locale: string,
): { rows: TimelineRow[]; summary: TimelineSummary } {
  // Token counts in a step's detail are read as figures, not amounts: no grouping, as before.
  const count = new Intl.NumberFormat(locale, { useGrouping: false });
  const first = events.find((e) => "at" in e) as { at: string } | undefined;
  const origin = first ? time(first.at) : 0;
  const offset = (iso: string) => Math.max(0, time(iso) - origin);
  const rows: TimelineRow[] = [];
  const byKey = new Map<string, TimelineRow>();
  const summary: TimelineSummary = {
    status: "running",
    ms: undefined,
    tokens: undefined,
    error: undefined,
    modelCalls: 0,
    toolCalls: 0,
  };

  for (const e of events) {
    switch (e.type) {
      case "step_started": {
        const row: TimelineRow = {
          key: `step:${e.stepId}`,
          kind: "step",
          agent: e.agent,
          label: e.agent === AGENT_MAIN ? t("build.run.thinking") : t("build.run.agentThinking", { agent: e.agent }),
          startMs: offset(e.at),
          ms: undefined,
          status: "running",
          detail: e.model,
        };
        byKey.set(row.key, row);
        rows.push(row);
        break;
      }
      case "step_finished": {
        summary.modelCalls += 1;
        const row = byKey.get(`step:${e.stepId}`);
        if (!row) break;
        row.ms = e.ms;
        row.status = e.error ? "error" : "ok";
        row.tokens = e.tokens;
        if (e.error) row.error = e.error;
        const tokensIn = count.format(e.tokens.input + e.tokens.cachedInput);
        row.detail = [
          e.model,
          e.tokens.cachedInput
            ? t("build.run.tokensInCached", { n: tokensIn, cached: count.format(e.tokens.cachedInput) })
            : t("build.run.tokensIn", { n: tokensIn }),
          t("build.run.tokensOut", { n: count.format(e.tokens.output) }),
          ...(e.toolCalls ? [t("build.run.toolCalls", { count: e.toolCalls })] : []),
        ].join(" · ");
        break;
      }
      case "tool_started": {
        const row: TimelineRow = {
          key: `tool:${e.callId}`,
          kind: "tool",
          agent: e.agent,
          label: e.card?.label ?? e.tool,
          startMs: offset(e.at),
          ms: undefined,
          status: "running",
          detail: e.card
            ? cardRunDetail(e.card.version, t)
            : e.agent === AGENT_MAIN
              ? ""
              : t("build.run.by", { agent: e.agent }),
          input: e.input,
        };
        byKey.set(row.key, row);
        rows.push(row);
        break;
      }
      case "tool_finished": {
        summary.toolCalls += 1;
        let row = byKey.get(`tool:${e.callId}`);
        if (!row) {
          // Only the end arrived (a live stream joined late): place it by its duration.
          row = {
            key: `tool:${e.callId}`,
            kind: "tool",
            agent: e.agent,
            label: e.card?.label ?? e.tool,
            startMs: Math.max(0, offset(e.at) - e.ms),
            ms: e.ms,
            status: "ok",
            detail: e.card ? cardRunDetail(e.card.version, t) : "",
          };
          byKey.set(row.key, row);
          rows.push(row);
        }
        row.ms = e.ms;
        row.status = e.ok ? "ok" : "error";
        row.output = e.output;
        if (e.error) row.error = e.error;
        break;
      }
      case "retrieval":
        rows.push({
          key: `retrieval:${e.knowledge}:${rows.length}`,
          kind: "retrieval",
          agent: e.agent,
          label: t("build.run.searched", { knowledge: e.knowledge }),
          startMs: Math.max(0, offset(e.at) - e.ms),
          ms: e.ms,
          status: "ok",
          detail: t("build.run.passages", { count: e.hits }),
          input: e.query,
        });
        break;
      case "approval_required":
        rows.push({
          key: `approval:${rows.length}`,
          kind: "approval",
          agent: AGENT_MAIN,
          label: t("build.run.waitingApproval"),
          startMs: offset(e.at),
          ms: 0,
          status: "ok",
          detail: e.actions.map((a) => a.tool).join(", "),
          input: e.actions.map((a) => `${a.tool} ${a.input}`).join("\n"),
        });
        break;
      case "message":
        rows.push({
          key: `message:${rows.length}`,
          kind: "message",
          agent: AGENT_MAIN,
          label: t("build.run.replied"),
          startMs: offset(e.at),
          ms: 0,
          status: "ok",
          detail: "",
          output: e.text,
        });
        break;
      case "run_finished":
        summary.status = e.status;
        summary.ms = e.ms;
        summary.tokens = e.tokens;
        summary.error = e.error;
        for (const r of rows)
          if (r.status === "running")
            r.status = e.status === "completed" || e.status === "waiting_approval" ? "ok" : "error";
        break;
      case "run_started":
      case "token":
        break;
    }
  }
  rows.sort((a, b) => a.startMs - b.startMs);
  return { rows, summary };
}

/** The graph node a live event belongs to, for lighting it up in the test chat. */
export function graphNodeOf(event: AgentRunEvent, toolOwner: (tool: string) => string | undefined): string | undefined {
  if (event.type === "step_started" || event.type === "step_finished")
    return event.agent === AGENT_MAIN ? "agent" : `subagent:${event.agent}`;
  if (event.type === "tool_started" || event.type === "tool_finished") return toolOwner(event.tool);
  if (event.type === "retrieval") return `knowledge:${event.knowledge}`;
  return undefined;
}

/**
 * What the agent is doing right now, in a few words, from the run's own events (the test chat's
 * answering line): the tool it waits on, the knowledge it just searched, or thinking and writing.
 */
export function liveStatus(events: readonly AgentRunEvent[], t: Translate): string {
  const openTools = new Map<string, string>();
  let step: { agent: string; writing: boolean } | undefined;
  let searched: string | undefined;
  for (const e of events) {
    if (e.type === "tool_started") openTools.set(e.callId, e.tool);
    else if (e.type === "tool_finished") openTools.delete(e.callId);
    else if (e.type === "step_started") {
      step = { agent: e.agent, writing: false };
      searched = undefined;
    } else if (e.type === "step_finished") step = undefined;
    else if (e.type === "token" && step) step.writing = true;
    else if (e.type === "retrieval") searched = e.knowledge;
  }
  const tool = [...openTools.values()].at(-1);
  if (tool) return t("build.live.using", { tool });
  if (step) {
    if (step.agent === AGENT_MAIN) return t(step.writing ? "build.live.writing" : "build.run.thinking");
    return t(step.writing ? "build.live.agentWriting" : "build.live.agentThinking", { agent: step.agent });
  }
  if (searched) return t("build.run.searched", { knowledge: searched });
  // Between a tool's answer and the next model call the agent is reading what came back.
  return events.some((e) => e.type !== "run_started") ? t("build.run.thinking") : t("build.live.starting");
}

function cardRunDetail(version: number, t: Translate): string {
  return [t("cards.version", { version }), t("cards.costUnavailable")].join(" · ");
}
