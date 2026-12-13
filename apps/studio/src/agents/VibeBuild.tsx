import { Check, CircleNotch, Globe, Robot, Sparkle, WarningCircle } from "@phosphor-icons/react";
import { Banner, Button, MotionScope, useMotionTokens } from "@wakeel/ui";
import { m } from "motion/react";
import { type LocaleContextValue, type MessageKey, useLocale } from "../i18n";
import type { CreateProgress, CreateStep, KnowledgeProgress } from "./create";
import { stepState } from "./create";
import { FileStackArt } from "./VibeArt";

/**
 * The live build (ADR-081 §2, ADR-082). The step that is running opens into a card with a light
 * travelling around it and a drawing of what it does; finished steps fold into pills above it;
 * steps still to come wait, dimmed, below. Every number is the backend's: pages found and read,
 * files read. Nothing is slowed down to show an animation.
 */

export interface StepView {
  step: CreateStep;
  title: string;
  detail: string;
  explain: string;
}

/** Builds the steps' words in the builder's language; every number is formatted for it. */
export function stepsFor(
  hasWebsite: boolean,
  files: number,
  progress: CreateProgress,
  k: KnowledgeProgress | undefined,
  { t, formatNumber }: Pick<LocaleContextValue, "t" | "formatNumber">,
): StepView[] {
  const out: StepView[] = [
    {
      step: "agent",
      title: t("agentsHome.build.agent.title"),
      detail: t("agentsHome.build.agent.detail"),
      explain: t("agentsHome.build.agent.explain"),
    },
  ];
  if (hasWebsite)
    out.push({
      step: "website",
      title: t("agentsHome.build.website.title"),
      detail: !k
        ? t("agentsHome.build.website.finding")
        : k.crawling
          ? t("agentsHome.build.website.crawling", { count: k.pagesFound, read: formatNumber(k.pagesRead) })
          : t("agentsHome.build.website.read", { count: k.pagesRead, found: formatNumber(k.pagesFound) }),
      explain: t("agentsHome.build.website.explain"),
    });
  if (files > 0)
    out.push({
      step: "files",
      title: t("agentsHome.build.files.title"),
      detail:
        progress.step === "files"
          ? t("agentsHome.build.files.uploaded", {
              done: formatNumber(progress.uploaded ?? 0),
              total: formatNumber(files),
            })
          : k
            ? t("agentsHome.build.files.read", { done: formatNumber(k.filesRead), total: formatNumber(k.files) })
            : t("agentsHome.build.files.count", { count: files }),
      explain: t("agentsHome.build.files.explain"),
    });
  if (hasWebsite || files > 0)
    out.push({
      step: "learning",
      title: t("agentsHome.build.learning.title"),
      detail: k
        ? t("agentsHome.build.learning.indexed", { count: k.pagesRead + k.filesRead })
        : t("agentsHome.build.learning.waiting"),
      explain: t("agentsHome.build.learning.explain"),
    });
  out.push({
    step: "draft",
    title: t("agentsHome.build.draft.title"),
    detail: t("agentsHome.build.draft.detail"),
    explain: t("agentsHome.build.draft.explain"),
  });
  return out;
}

/** What each ingestion stage is called on the build, in the order the pipeline runs them. */
const STAGE_LABEL: Record<string, MessageKey> = {
  fetch: "agentsHome.build.stage.fetch",
  parse: "agentsHome.build.stage.parse",
  normalise: "agentsHome.build.stage.normalise",
  chunk: "agentsHome.build.stage.chunk",
  embed: "agentsHome.build.stage.embed",
  index: "agentsHome.build.stage.index",
};

/**
 * The pipeline as it runs: every stage with how many documents passed it, how many are in it now,
 * and how many failed there. All numbers are the api's; nothing is estimated.
 */
function StageCounts({ k }: { k: KnowledgeProgress }) {
  const { t, formatNumber } = useLocale();
  if (k.stages.length === 0) return null;
  return (
    <ol className="wk-stage-counts" aria-label={t("agentsHome.build.stages")}>
      {k.stages.map((st) => {
        const label = STAGE_LABEL[st.stage];
        return (
          <li key={st.stage} data-active={st.running > 0 ? "true" : undefined}>
            <span className="truncate text-small text-secondary">{label ? t(label) : st.stage}</span>
            <span className="text-heading font-semibold tabular-nums text-primary">{formatNumber(st.done)}</span>
            <span className="truncate text-small tabular-nums">
              {st.failed > 0 ? (
                <bdi className="text-error">
                  {t("agentsHome.build.stageFailed", { count: formatNumber(st.failed) })}
                </bdi>
              ) : st.running > 0 ? (
                <bdi className="text-accent-text">
                  {t("agentsHome.build.stageRunning", { count: formatNumber(st.running) })}
                </bdi>
              ) : (
                <span className="text-tertiary">{t("agentsHome.build.stageUpToDate")}</span>
              )}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

/** A drawing of what the running step does. Symbolic, never a fake statistic. */
function StepArt({ step }: { step: CreateStep }) {
  if (step === "website")
    return (
      <div className="wk-stage-art" aria-hidden="true">
        <span className="wk-stage-art-core wk-float">
          <Globe className="size-tile" weight="duotone" />
        </span>
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <span key={i} className="wk-stage-dot wk-breathe" data-i={i} />
        ))}
      </div>
    );
  if (step === "files") return <FileStackArt />;
  if (step === "learning")
    return (
      <div className="wk-stage-art" aria-hidden="true">
        <span className="wk-embed-grid">
          {Array.from({ length: 12 }, (_, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: a fixed decorative grid.
            <span key={i} className="wk-embed-node wk-breathe" data-i={i % 6} />
          ))}
        </span>
      </div>
    );
  return (
    <div className="wk-stage-art" aria-hidden="true">
      <span className="wk-stage-art-core wk-stage-art-core-accent wk-float">
        {step === "draft" ? (
          <Sparkle className="size-tile" weight="fill" />
        ) : (
          <Robot className="size-tile" weight="duotone" />
        )}
      </span>
    </div>
  );
}

export function VibeBuild({
  steps,
  progress,
  knowledge,
  onProceed,
  proceeding = false,
}: {
  steps: StepView[];
  progress: CreateProgress;
  knowledge: KnowledgeProgress | undefined;
  /** "Write the agent now": draft from what is read so far while reading carries on. */
  onProceed?: () => void;
  proceeding?: boolean;
}) {
  const tokens = useMotionTokens();
  const { t, formatNumber } = useLocale();
  const states = steps.map((s) => stepState(s.step, progress, knowledge));
  const done = steps.filter((_, i) => states[i] === "done");
  const working = steps.filter((_, i) => states[i] === "working");
  const waiting = steps.filter((_, i) => states[i] === "waiting");
  const percent = Math.round(((done.length + working.length * 0.5) / steps.length) * 100);
  const lead = working.at(-1);
  const readSoFar = knowledge ? knowledge.pagesRead + knowledge.filesRead : 0;
  const canProceed =
    onProceed !== undefined && progress.step === "learning" && knowledge !== undefined && !knowledge.settled;

  return (
    <MotionScope>
      <section aria-label={t("agentsHome.build.section")} className="wk-halo-backdrop flex flex-col gap-8">
        <div className="flex flex-col gap-3">
          <span className="wk-vibe-eyebrow">
            <Sparkle className="size-icon" weight="fill" aria-hidden="true" />
            {t("agentsHome.build.percent", { percent: formatNumber(percent / 100, { style: "percent" }) })}
          </span>
          <h1 className="text-display font-semibold text-primary">{t("agentsHome.build.title")}</h1>
          <p className="text-content text-secondary">{t("agentsHome.build.lead")}</p>
        </div>

        <div
          className="wk-vibe-rail"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
          aria-label={t("agentsHome.build.progress")}
        >
          <span className="wk-vibe-rail-fill" style={{ width: `${Math.min(100, Math.max(4, percent))}%` }} />
        </div>

        {done.length > 0 || working.length > 1 ? (
          <ul className="flex flex-wrap gap-3" aria-label={t("agentsHome.build.steps")}>
            {done.map((s) => (
              <m.li
                key={s.step}
                className="wk-step-pill"
                initial={tokens.reduced ? false : { opacity: 0, scale: 0.96 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={tokens.liquid.expressive}
              >
                <Check className="size-icon text-success" weight="bold" aria-hidden="true" />
                {s.title}
              </m.li>
            ))}
            {working
              .filter((s) => s !== lead)
              .map((s) => (
                <li key={s.step} className="wk-step-pill wk-step-pill-working">
                  <CircleNotch className="wk-spin size-icon text-accent-text" weight="bold" aria-hidden="true" />
                  <span>{s.title}</span>
                  <span dir="auto" className="tabular-nums text-tertiary">
                    {s.detail}
                  </span>
                </li>
              ))}
          </ul>
        ) : null}

        <div aria-live="polite">
          {lead ? (
            // Keyed by step: a new step replays the entrance (CSS, so reduced motion and screenshots
            // get the settled frame).
            <article key={lead.step} className="wk-stage-card wk-stage-enter wk-processing wk-glow">
              <StepArt step={lead.step} />
              <div className="flex min-w-0 flex-1 flex-col gap-3">
                <span className="text-small font-medium text-accent-text">{t("agentsHome.build.inProgress")}</span>
                <h2 className="text-heading font-semibold text-primary">{lead.title}</h2>
                <p dir="auto" className="text-content tabular-nums text-primary">
                  {lead.detail}
                </p>
                <p className="text-body text-secondary">{lead.explain}</p>
                {knowledge && (lead.step === "website" || lead.step === "files" || lead.step === "learning") ? (
                  <StageCounts k={knowledge} />
                ) : null}
              </div>
            </article>
          ) : null}
        </div>

        {canProceed ? (
          <div className="wk-proceed">
            <p className="text-body text-secondary">
              {readSoFar > 0
                ? t("agentsHome.build.proceed.some", { count: readSoFar })
                : t("agentsHome.build.proceed.none")}
            </p>
            <Button onClick={onProceed} disabled={proceeding}>
              {t(proceeding ? "agentsHome.build.proceeding" : "agentsHome.build.proceed")}
            </Button>
          </div>
        ) : null}

        {waiting.length > 0 ? (
          <ol className="flex flex-col gap-2" aria-label={t("agentsHome.build.next")}>
            {waiting.map((s) => (
              <li key={s.step} className="wk-step-waiting">
                <span className="wk-step-waiting-dot" aria-hidden="true" />
                {s.title}
              </li>
            ))}
          </ol>
        ) : null}

        {knowledge && knowledge.failed.length > 0 ? (
          <Banner tone="warning" title={t("agentsHome.build.failed.title")}>
            <span className="flex items-start gap-3" dir="auto">
              <WarningCircle className="size-icon shrink-0" aria-hidden="true" />
              {t("agentsHome.build.failed.detail", {
                sources: knowledge.failed.join(t("agentsHome.listSeparator")),
              })}
            </span>
          </Banner>
        ) : null}
      </section>
    </MotionScope>
  );
}
