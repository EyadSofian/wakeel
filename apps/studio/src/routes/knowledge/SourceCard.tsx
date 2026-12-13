import {
  ArrowsClockwise,
  Check,
  CheckCircle,
  CircleNotch,
  DownloadSimple,
  Globe,
  type Icon,
  TextAa,
  Trash,
  TreeStructure,
  WarningCircle,
} from "@phosphor-icons/react";
import { ERRORS, type ErrorCode, type KnowledgeSourceSummary } from "@wakeel/contracts/browser";
import { Button } from "@wakeel/ui";
import type { ReactNode } from "react";
import { fileKind } from "../../agents/KnowledgeDrop";
import { isSettled, type Phase, sourcePhase, stageViews } from "./ingest";

/**
 * One source of a knowledge base (ADR-082). While it is read, the card carries the travelling light
 * and its six stages: finished ones fold into pills, the running one opens with its counters, the
 * rest wait. Every number is the API's.
 */

const n = (value: number) => value.toLocaleString("en");

function kindOf(s: KnowledgeSourceSummary): { icon: Icon; label: string; tone: string } {
  if (s.kind === "file") return fileKind(s.label);
  if (s.kind === "text") return { icon: TextAa, label: "Text", tone: "bg-cat-ai-subtle text-cat-ai" };
  if (s.kind === "sitemap") return { icon: TreeStructure, label: "Sitemap", tone: "bg-cat-flow-subtle text-cat-flow" };
  if (s.kind === "url") return { icon: Globe, label: "Web page", tone: "bg-cat-flow-subtle text-cat-flow" };
  return { icon: Globe, label: "Website", tone: "bg-cat-flow-subtle text-cat-flow" };
}

const PHASE_LABEL: Record<Phase, string> = {
  queued: "Queued",
  discovering: "Finding pages",
  processing: "Reading",
  ready: "Ready",
  partial: "Ready with gaps",
  failed: "Failed",
};

/** The catalogue's fix for a failure, so the card says how to recover, not only what broke. */
export function fixFor(code: string): string | undefined {
  return code in ERRORS ? ERRORS[code as ErrorCode].fix.replace(/\{\w+\}/g, "").trim() || undefined : undefined;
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
  const phase = sourcePhase(s);
  const working = !isSettled(phase);
  const kind = kindOf(s);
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
          <Glyph className="size-icon-lg" weight="duotone" />
        </span>
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-body font-medium text-primary">
            <bdi dir="auto">{s.label}</bdi>
          </span>
          <span className="text-small text-tertiary">
            {kind.label}
            {s.lastSyncedAt ? ` · synced ${new Date(s.lastSyncedAt).toLocaleString()}` : ""}
          </span>
        </div>
        <span className={`wk-phase wk-phase-${phase}`}>
          {working ? (
            <CircleNotch className="wk-spin size-icon" weight="bold" aria-hidden="true" />
          ) : phase === "ready" ? (
            <CheckCircle className="size-icon" weight="fill" aria-hidden="true" />
          ) : (
            <WarningCircle className="size-icon" weight="fill" aria-hidden="true" />
          )}
          {PHASE_LABEL[phase]}
        </span>
        <div className="flex gap-1">
          {onDownload ? (
            <IconAction label={`Download ${s.label}`} onClick={onDownload}>
              <DownloadSimple className="size-icon" />
            </IconAction>
          ) : null}
          <IconAction label={`Sync ${s.label}`} disabled={syncing || working} onClick={onSync}>
            <ArrowsClockwise className="size-icon" />
          </IconAction>
          <IconAction label={`Remove ${s.label}`} onClick={onRemove}>
            <Trash className="size-icon" />
          </IconAction>
        </div>
      </header>

      {s.documents > 0 ? (
        <div className="flex flex-col gap-3">
          <div className="flex items-baseline justify-between gap-4 text-small">
            <span className="tabular-nums text-primary">
              {n(s.ready)} of {n(s.documents)} {s.documents === 1 ? "document" : "documents"} ready
            </span>
            {s.failed > 0 ? <span className="tabular-nums text-secondary">{n(s.failed)} could not be read</span> : null}
          </div>
          <div
            className="wk-vibe-rail"
            role="progressbar"
            aria-label={`${s.label} progress`}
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
        <p className="text-small text-secondary">Following the links on the site, politely.</p>
      ) : phase === "queued" ? (
        <p className="text-small text-secondary">Waiting for a worker to pick it up.</p>
      ) : null}

      {working && s.documents > 0 ? <Stages source={s} /> : null}

      {failure && (phase === "failed" || phase === "partial") ? (
        <div className="wk-source-failure" role={phase === "failed" ? "alert" : "status"}>
          <WarningCircle className="size-icon shrink-0 text-warning" weight="fill" aria-hidden="true" />
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <p dir="auto" className="text-body font-medium text-primary">
              {failure.title}
            </p>
            {fixFor(failure.code) ? <p className="text-small text-secondary">{fixFor(failure.code)}</p> : null}
          </div>
          <Button size="compact" disabled={syncing} onClick={onSync}>
            Retry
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
  const views = stageViews(source);
  return (
    <ol className="flex flex-wrap items-center gap-2" aria-label="Stages">
      {views.map((v) =>
        v.state === "active" ? (
          <li key={v.stage} className="wk-stage-chip wk-stage-chip-active" aria-current="step">
            <CircleNotch className="wk-spin size-icon text-accent-text" weight="bold" aria-hidden="true" />
            <span className="font-medium text-primary">{v.label}</span>
            <span className="tabular-nums text-secondary">
              {n(v.done)} done{v.running > 0 ? ` · ${n(v.running)} running` : ""}
            </span>
          </li>
        ) : v.state === "done" ? (
          <li key={v.stage} className="wk-stage-chip wk-stage-chip-done">
            <Check className="size-icon text-success" weight="bold" aria-hidden="true" />
            {v.label}
          </li>
        ) : (
          <li key={v.stage} className="wk-stage-chip wk-stage-chip-waiting">
            {v.label}
          </li>
        ),
      )}
    </ol>
  );
}
