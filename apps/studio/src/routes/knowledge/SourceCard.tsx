import { ERRORS, type ErrorCode, type KnowledgeSourceSummary } from "@wakeel/contracts/browser";
import { Button } from "@wakeel/ui";
import {
  CaseSensitive,
  Check,
  CircleAlert,
  CircleCheck,
  Database,
  Download,
  Globe,
  LoaderCircle,
  type LucideIcon,
  RefreshCw,
  Trash2,
  Workflow,
} from "lucide-react";
import type { ReactNode } from "react";
import { fileKind } from "../../agents/KnowledgeDrop";
import { errorText, type LocaleContextValue, localiseProblem, type MessageKey, useLocale } from "../../i18n";
import { isSettled, type Phase, sourcePhase, stageViews } from "./ingest";

/**
 * One source of a knowledge base (ADR-082). While it is read, the card carries the travelling light
 * and its six stages: finished ones fold into pills, the running one opens with its counters, the
 * rest wait. Every number is the API's.
 */

type T = LocaleContextValue["t"];

function kindOf(s: KnowledgeSourceSummary, t: T): { icon: LucideIcon; label: string; tone: string } {
  if (s.kind === "file") return fileKind(s.label, t);
  if (s.kind === "text")
    return { icon: CaseSensitive, label: t("knowledge.kind.text"), tone: "bg-cat-ai-subtle text-cat-ai" };
  if (s.kind === "database")
    return { icon: Database, label: t("knowledge.kind.database"), tone: "bg-cat-tool-subtle text-cat-tool" };
  if (s.kind === "sitemap")
    return { icon: Workflow, label: t("knowledge.kind.sitemap"), tone: "bg-cat-flow-subtle text-cat-flow" };
  if (s.kind === "url")
    return { icon: Globe, label: t("knowledge.kind.url"), tone: "bg-cat-flow-subtle text-cat-flow" };
  return { icon: Globe, label: t("knowledge.kind.website"), tone: "bg-cat-flow-subtle text-cat-flow" };
}

const PHASE_LABEL: Record<Phase, MessageKey> = {
  queued: "knowledge.phase.queued",
  discovering: "knowledge.phase.discovering",
  processing: "knowledge.phase.processing",
  ready: "knowledge.phase.ready",
  partial: "knowledge.phase.partial",
  failed: "knowledge.phase.failed",
};

/** The same fields as `Date.prototype.toLocaleString()`, in the active locale. */
const SYNCED_AT: Intl.DateTimeFormatOptions = {
  year: "numeric",
  month: "numeric",
  day: "numeric",
  hour: "numeric",
  minute: "numeric",
  second: "numeric",
};

/**
 * The catalogue's fix for a failure, in the session's language, so the card says how to recover,
 * not only what broke. A fix that needs values the failure does not carry is left out.
 */
export function fixFor(code: string, locale: string): string | undefined {
  if (!(code in ERRORS)) return undefined;
  const fix = errorText(code as ErrorCode, locale).fix;
  return /\{\w+\}/.test(fix) ? undefined : fix;
}

export function SourceCard({
  source: s,
  syncing,
  onSync,
  onRemove,
  onDownload,
}: {
  source: KnowledgeSourceSummary;
  syncing: boolean;
  onSync(): void;
  onRemove(): void;
  /** A file source's original, for download (ADR-099 §7). */
  onDownload?(): void;
}) {
  const { t, formatNumber: n, formatDate, locale } = useLocale();
  const phase = sourcePhase(s);
  const working = !isSettled(phase);
  const kind = kindOf(s, t);
  const Glyph = kind.icon;
  const finished = s.ready + s.failed;
  const failure = s.error ?? s.lastFailure;
  return (
    <article
      aria-label={s.label}
      className={`wk-source-card wk-stage-enter ${working ? "wk-processing wk-glow" : ""} ${phase === "ready" ? "wk-processed" : ""}`}
    >
      <header className="flex items-center gap-5">
        <span className={`wk-file-row-tile ${kind.tone}`} aria-hidden="true">
          <Glyph className="size-icon-lg" />
        </span>
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-body font-medium text-primary">
            <bdi dir="auto">{s.label}</bdi>
          </span>
          <span className="text-small text-tertiary">
            {s.lastSyncedAt
              ? t("knowledge.source.synced", {
                  kind: kind.label,
                  when: formatDate(new Date(s.lastSyncedAt), SYNCED_AT),
                })
              : kind.label}
          </span>
        </div>
        <span className={`wk-phase wk-phase-${phase}`}>
          {working ? (
            <LoaderCircle className="wk-spin size-icon" aria-hidden="true" />
          ) : phase === "ready" ? (
            <CircleCheck className="size-icon" aria-hidden="true" />
          ) : (
            <CircleAlert className="size-icon" aria-hidden="true" />
          )}
          {t(PHASE_LABEL[phase])}
        </span>
        <div className="flex gap-1">
          {onDownload ? (
            <IconAction label={t("knowledge.source.download", { label: s.label })} onClick={onDownload}>
              <Download className="size-icon" />
            </IconAction>
          ) : null}
          <IconAction
            label={t("knowledge.source.sync", { label: s.label })}
            disabled={syncing || working}
            onClick={onSync}
          >
            <RefreshCw className="size-icon" />
          </IconAction>
          <IconAction label={t("knowledge.source.remove", { label: s.label })} onClick={onRemove}>
            <Trash2 className="size-icon" />
          </IconAction>
        </div>
      </header>

      {s.documents > 0 ? (
        <div className="flex flex-col gap-3">
          <div className="flex items-baseline justify-between gap-4 text-small">
            <span className="tabular-nums text-primary">
              {t("knowledge.source.ready", { ready: n(s.ready), count: s.documents })}
            </span>
            {s.failed > 0 ? (
              <span className="tabular-nums text-secondary">{t("knowledge.source.failed", { count: s.failed })}</span>
            ) : null}
          </div>
          <div
            className="wk-vibe-rail"
            role="progressbar"
            aria-label={t("knowledge.source.progress", { label: s.label })}
            aria-valuemin={0}
            aria-valuemax={s.documents}
            aria-valuenow={finished}
          >
            <span className="wk-vibe-rail-fill" style={{ width: `${(s.ready / s.documents) * 100}%` }} />
            {s.failed > 0 ? (
              <span
                className="wk-rail-failed"
                style={{
                  insetInlineStart: `${(s.ready / s.documents) * 100}%`,
                  width: `${(s.failed / s.documents) * 100}%`,
                }}
              />
            ) : null}
          </div>
        </div>
      ) : phase === "discovering" ? (
        <p className="text-small text-secondary">{t("knowledge.source.discovering")}</p>
      ) : phase === "queued" ? (
        <p className="text-small text-secondary">{t("knowledge.source.queued")}</p>
      ) : null}

      {working && s.documents > 0 ? <Stages source={s} /> : null}

      {failure && (phase === "failed" || phase === "partial") ? (
        <div className="wk-source-failure" role={phase === "failed" ? "alert" : "status"}>
          <CircleAlert className="size-icon shrink-0 text-warning" aria-hidden="true" />
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <p dir="auto" className="text-body font-medium text-primary">
              {localiseProblem({ ...failure, fix: "" }, locale).title}
            </p>
            {fixFor(failure.code, locale) ? (
              <p className="text-small text-secondary">{fixFor(failure.code, locale)}</p>
            ) : null}
          </div>
          <Button size="compact" disabled={syncing} onClick={onSync}>
            {t("knowledge.source.retry")}
          </Button>
        </div>
      ) : null}
    </article>
  );
}

function IconAction({
  label,
  disabled,
  onClick,
  children,
}: {
  label: string;
  disabled?: boolean;
  onClick(): void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className="flex size-control items-center justify-center rounded-md text-tertiary transition-colors hover:bg-subtle hover:text-primary disabled:cursor-not-allowed disabled:opacity-50"
    >
      {children}
    </button>
  );
}

function Stages({ source }: { source: KnowledgeSourceSummary }) {
  const { t, formatNumber: n } = useLocale();
  const views = stageViews(source);
  return (
    <ol className="flex flex-wrap items-center gap-2" aria-label={t("knowledge.stages")}>
      {views.map((v) =>
        v.state === "active" ? (
          <li key={v.stage} className="wk-stage-chip wk-stage-chip-active" aria-current="step">
            <LoaderCircle className="wk-spin size-icon text-accent-text" aria-hidden="true" />
            <span className="font-medium text-primary">{t(v.labelKey)}</span>
            <span className="tabular-nums text-secondary">
              {v.running > 0
                ? t("knowledge.stage.doneRunning", { done: n(v.done), running: n(v.running) })
                : t("knowledge.stage.done", { done: n(v.done) })}
            </span>
          </li>
        ) : v.state === "done" ? (
          <li key={v.stage} className="wk-stage-chip wk-stage-chip-done">
            <Check className="size-icon text-success" aria-hidden="true" />
            {t(v.labelKey)}
          </li>
        ) : (
          <li key={v.stage} className="wk-stage-chip wk-stage-chip-waiting">
            {t(v.labelKey)}
          </li>
        ),
      )}
    </ol>
  );
}
