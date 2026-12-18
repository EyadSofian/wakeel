import type { AgentRunEvent } from "@wakeel/contracts/browser";
import { CATEGORY_CLASSES, type Category } from "@wakeel/ui";
import { ChevronRight } from "lucide-react";
import { useMemo, useState } from "react";
import { localiseProblem, useLocale } from "../i18n";
import { fmtMs, type RowKind, type TimelineRow, timeline } from "./run-timeline";

/**
 * A run as a timeline (ADR-079 §3 "Runs"): each step on its own row with a bar placed on the run's
 * time axis, so the slow part and the failed part are visible at a glance. A row opens to show what
 * went in and what came out.
 */

const CATEGORY: Record<RowKind, Category> = {
  step: "ai",
  tool: "tool",
  retrieval: "trigger",
  approval: "human",
  message: "flow",
};

export function RunSummary({ events }: { events: readonly AgentRunEvent[] }) {
  const { t, locale, formatNumber } = useLocale();
  const { summary } = useMemo(() => timeline(events, t, locale), [events, t, locale]);
  const tone =
    summary.status === "failed" || summary.status === "stopped"
      ? "text-error"
      : summary.status === "running"
        ? "text-secondary"
        : "text-success";
  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-small text-secondary">
      <span className={`font-medium ${tone}`}>{t(`build.runStatus.${summary.status}`)}</span>
      {/* Each figure is isolated and takes the direction of its own words, so units stay beside their numbers in either language. */}
      <bdi className="tabular-nums">{fmtMs(summary.ms, t, locale)}</bdi>
      <bdi className="tabular-nums">
        {t("build.summary.modelCalls", { count: summary.modelCalls })} ·{" "}
        {t("build.run.toolCalls", { count: summary.toolCalls })}
      </bdi>
      {summary.tokens ? (
        <bdi className="tabular-nums">
          {t("build.summary.tokens", {
            in: formatNumber(summary.tokens.input + summary.tokens.cachedInput),
            out: formatNumber(summary.tokens.output),
          })}
        </bdi>
      ) : null}
    </div>
  );
}

export function Timeline({ events, empty }: { events: readonly AgentRunEvent[]; empty?: string }) {
  const { t, locale } = useLocale();
  const { rows, summary } = useMemo(() => timeline(events, t, locale), [events, t, locale]);
  const total = Math.max(1, summary.ms ?? Math.max(...rows.map((r) => r.startMs + (r.ms ?? 0)), 1));
  if (rows.length === 0) return <p className="text-body text-tertiary">{empty ?? t("build.timeline.empty")}</p>;
  return (
    <div className="flex flex-col gap-3">
      {summary.error ? (
        <div role="alert" className="rounded-md border border-error bg-error-subtle px-5 py-4">
          <p className="text-body font-medium text-error">{summary.error.title}</p>
          {summary.error.fix ? <p className="text-small text-secondary">{summary.error.fix}</p> : null}
          {summary.error.detail ? (
            <p dir="auto" className="break-words font-mono text-small text-tertiary">
              {summary.error.detail}
            </p>
          ) : null}
        </div>
      ) : null}
      <ol className="flex flex-col">
        {rows.map((row) => (
          <Row key={row.key} row={row} total={total} />
        ))}
      </ol>
    </div>
  );
}

function Row({ row, total }: { row: TimelineRow; total: number }) {
  const { t, locale } = useLocale();
  const [open, setOpen] = useState(row.status === "error");
  const c = CATEGORY_CLASSES[CATEGORY[row.kind]];
  const left = `${Math.min(98, (row.startMs / total) * 100)}%`;
  const width = `${Math.max(1.5, ((row.ms ?? total - row.startMs) / total) * 100)}%`;
  const expandable = Boolean(row.input || row.output || row.error);
  const problem = row.error ? localiseProblem(row.error, locale) : undefined;
  return (
    <li className="border-b border-hairline last:border-b-0">
      <button
        type="button"
        onClick={() => expandable && setOpen((o) => !o)}
        aria-expanded={expandable ? open : undefined}
        className="grid w-full grid-cols-12 items-center gap-4 py-3 text-start hover:bg-subtle"
      >
        <span className="col-span-5 flex min-w-0 items-center gap-3">
          <ChevronRight
            className={`size-icon-sm shrink-0 text-tertiary transition-transform ${open ? "rotate-90" : ""} ${expandable ? "" : "invisible"}`}
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <span
            className={`size-status-dot shrink-0 rounded-full ${row.status === "error" ? "bg-error" : row.status === "running" ? "wk-pulse-dot bg-accent" : c.dot}`}
            aria-hidden="true"
          />
          <span className="flex min-w-0 flex-col">
            <span dir="auto" className="truncate text-body text-primary">
              {row.label}
              {row.agent !== "main" && row.kind !== "step" ? (
                <span className="text-tertiary"> · {row.agent}</span>
              ) : null}
            </span>
            {row.connectionName ? (
              <span dir="auto" className="break-words text-small text-secondary">
                {row.connectionName}
              </span>
            ) : null}
            {row.detail ? (
              <span dir="auto" className="truncate text-small text-tertiary">
                {row.detail}
              </span>
            ) : null}
          </span>
        </span>
        <span className="relative col-span-5 h-2 rounded-full bg-subtle" aria-hidden="true">
          <span
            className={`absolute top-0 h-2 rounded-full ${row.status === "error" ? "bg-error" : c.dot}`}
            style={{ insetInlineStart: left, width }}
          />
        </span>
        <span
          className={`col-span-2 text-end text-small tabular-nums ${row.status === "error" ? "text-error" : "text-secondary"}`}
        >
          {row.status === "error" && row.ms === undefined ? (
            t("build.runStatus.failed")
          ) : (
            <bdi>{fmtMs(row.ms, t, locale)}</bdi>
          )}
        </span>
      </button>
      {open ? (
        <div className={`flex flex-col gap-4 pb-5 ps-9 ${row.connectionName ? "pt-2" : ""}`}>
          {problem ? (
            <p className="text-small">
              <span className="font-medium text-error">{problem.title}</span>
              {problem.fix ? <span className="text-secondary"> {problem.fix}</span> : null}
              {row.error?.detail ? (
                <span dir="auto" className="block break-words font-mono text-tertiary">
                  {row.error.detail}
                </span>
              ) : null}
            </p>
          ) : null}
          {row.input ? <Payload label={t("build.timeline.in")} text={row.input} /> : null}
          {row.output ? <Payload label={t("build.timeline.out")} text={row.output} /> : null}
        </div>
      ) : null}
    </li>
  );
}

function Payload({ label, text }: { label: string; text: string }) {
  return (
    <div className="flex flex-col gap-2">
      <span className="text-micro text-tertiary">{label}</span>
      <pre
        dir="auto"
        className="max-h-picker-height overflow-auto whitespace-pre-wrap break-words rounded-sm bg-subtle px-4 py-3 font-mono text-code-small text-primary"
      >
        {text}
      </pre>
    </div>
  );
}
