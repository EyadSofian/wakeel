import { Check, CircleNotch, Globe, Robot, Sparkle, WarningCircle } from "@phosphor-icons/react";
import { Banner, Button, MotionScope, useMotionTokens } from "@wakeel/ui";
import { m } from "motion/react";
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

function plural(n: number, one: string, many: string) {
  return `${n.toLocaleString("en")} ${n === 1 ? one : many}`;
}

export function stepsFor(
  hasWebsite: boolean,
  files: number,
  progress: CreateProgress,
  k: KnowledgeProgress | undefined,
): StepView[] {
  const out: StepView[] = [
    {
      step: "agent",
      title: "Setting up your agent",
      detail: "A private draft only you can see",
      explain: "Your agent gets its own workspace, knowledge base and test chat.",
    },
  ];
  if (hasWebsite)
    out.push({
      step: "website",
      title: "Reading your website",
      detail: !k
        ? "Finding every page"
        : k.crawling
          ? `${plural(k.pagesFound, "page", "pages")} found so far · ${k.pagesRead.toLocaleString("en")} read`
          : `${plural(k.pagesRead, "page", "pages")} read of ${k.pagesFound.toLocaleString("en")}`,
      explain: "Following every link on your site, politely, and skipping what robots.txt blocks.",
    });
  if (files > 0)
    out.push({
      step: "files",
      title: "Reading your documents",
      detail:
        progress.step === "files"
          ? `${progress.uploaded ?? 0} of ${files} uploaded`
          : k
            ? `${k.filesRead} of ${k.files} read`
            : plural(files, "file", "files"),
      explain: "Extracting the text of every page, tables and scanned pages included.",
    });
  if (hasWebsite || files > 0)
    out.push({
      step: "learning",
      title: "Learning your business",
      detail: k ? `${plural(k.pagesRead + k.filesRead, "source", "sources")} indexed` : "Indexing and embedding",
      explain: "Splitting everything into passages and turning each into a vector, in Arabic and English.",
    });
  out.push({
    step: "draft",
    title: "Writing your agent",
    detail: "Instructions, specialists, greeting and tests",
    explain: "Writing an agent that knows your company, from what it just learned.",
  });
  return out;
}

/** What each ingestion stage is called on the build, in the order the pipeline runs them. */
const STAGE_LABEL: Record<string, string> = {
  fetch: "Downloaded",
  parse: "Extracted",
  normalise: "Cleaned",
  chunk: "Split",
  embed: "Embedded",
  index: "Searchable",
};

/**
 * The pipeline as it runs: every stage with how many documents passed it, how many are in it now,
 * and how many failed there. All numbers are the api's; nothing is estimated.
 */
function StageCounts({ k }: { k: KnowledgeProgress }) {
  if (k.stages.length === 0) return null;
  return (
    <ol className="wk-stage-counts" aria-label="Reading, stage by stage">
      {k.stages.map((st) => (
        <li key={st.stage} data-active={st.running > 0 ? "true" : undefined}>
          <span className="truncate text-small text-secondary">{STAGE_LABEL[st.stage] ?? st.stage}</span>
          <span className="text-heading font-semibold tabular-nums text-primary">{st.done.toLocaleString("en")}</span>
          <span className="truncate text-small tabular-nums">
            {st.failed > 0 ? (
              <bdi className="text-error">{st.failed.toLocaleString("en")} failed</bdi>
            ) : st.running > 0 ? (
              <bdi className="text-accent-text">{st.running.toLocaleString("en")} running</bdi>
            ) : (
              <span className="text-tertiary">Up to date</span>
            )}
          </span>
        </li>
      ))}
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
      <section aria-label="Building your agent" className="wk-halo-backdrop flex flex-col gap-8">
        <div className="flex flex-col gap-3">
          <span className="wk-vibe-eyebrow">
            <Sparkle className="size-icon" weight="fill" aria-hidden="true" />
            Building · {percent}%
          </span>
          <h1 className="text-display font-semibold text-primary">Your agent is taking shape</h1>
          <p className="text-content text-secondary">
            It keeps going if you leave, and opens in a test chat when it is ready.
          </p>
        </div>

        <div
          className="wk-vibe-rail"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
          aria-label="Progress"
        >
          <span className="wk-vibe-rail-fill" style={{ width: `${Math.min(100, Math.max(4, percent))}%` }} />
        </div>

        {done.length > 0 || working.length > 1 ? (
          <ul className="flex flex-wrap gap-3" aria-label="Steps">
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
                <span className="text-small font-medium text-accent-text">In progress</span>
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
                ? `The agent can already search the ${plural(readSoFar, "page or file", "pages and files")} read so far. Write it now and the rest keeps being read in the background, or wait for everything.`
                : "Nothing is searchable yet. You can write the agent now; it learns each page as it is read."}
            </p>
            <Button onClick={onProceed} disabled={proceeding}>
              {proceeding ? "Writing after this check…" : "Write the agent now"}
            </Button>
          </div>
        ) : null}

        {waiting.length > 0 ? (
          <ol className="flex flex-col gap-2" aria-label="Next">
            {waiting.map((s) => (
              <li key={s.step} className="wk-step-waiting">
                <span className="wk-step-waiting-dot" aria-hidden="true" />
                {s.title}
              </li>
            ))}
          </ol>
        ) : null}

        {knowledge && knowledge.failed.length > 0 ? (
          <Banner tone="warning" title="Some sources could not be read">
            <span className="flex items-start gap-3" dir="auto">
              <WarningCircle className="size-icon shrink-0" aria-hidden="true" />
              {knowledge.failed.join(", ")}. The agent is built from the rest; you can retry them in Knowledge.
            </span>
          </Banner>
        ) : null}
      </section>
    </MotionScope>
  );
}
