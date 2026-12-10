import {
  ArrowRight,
  Check,
  CircleNotch,
  FileText,
  Globe,
  Robot,
  Sparkle,
  UploadSimple,
  WarningCircle,
  X,
} from "@phosphor-icons/react";
import { useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { DEFAULT_AGENT_MODEL } from "@wakeel/contracts";
import { Banner, Button } from "@wakeel/ui";
import { type DragEvent, type FormEvent, useEffect, useRef, useState } from "react";
import { useModels } from "../api/models";
import { useWorkspace } from "../api/queries";
import { AppShell } from "../shell/AppShell";
import { agentKeys } from "./api";
import {
  CreateFailed,
  type CreateProgress,
  type CreateStep,
  createAgentFrom,
  DEFAULT_PURPOSE,
  hasMissingKeys,
  type KnowledgeProgress,
  missingKeys,
  normaliseWebsite,
} from "./create";

/**
 * Vibe your agent (ADR-079 §3, ADR-081 §2). The person gives their website, their documents and,
 * if they like, a line about what the agent should do. The screen then turns into the build: every
 * line is a real step with real numbers (pages found and read, files read), and the agent opens in
 * the test chat when it is written. Nothing here needs to know what an agent is.
 */

const ACCEPT = ".pdf,.docx,.doc,.pptx,.xlsx,.csv,.txt,.md,.html";
const MAX_FILES = 20;
const PROVIDER_NAMES: Record<string, string> = { openai: "OpenAI", anthropic: "Anthropic", google: "Google" };

/** One-tap purposes; each adds its sentence to "What should it do?". */
const PURPOSES = [
  { label: "Answer customer questions", text: "Answer customers' questions about our products and services." },
  {
    label: "Capture leads",
    text: "Find out what the customer needs and collect their name and phone number for our sales team.",
  },
  { label: "Book appointments", text: "Help customers book an appointment or a call." },
  { label: "Support existing customers", text: "Help existing customers with their orders, accounts and problems." },
  { label: "Speak Egyptian Arabic", text: "Reply in Egyptian Arabic unless the customer writes in another language." },
] as const;

function plural(n: number, one: string, many: string) {
  return `${n.toLocaleString("en")} ${n === 1 ? one : many}`;
}

interface StepView {
  step: CreateStep;
  title: string;
  detail: string;
}

function stepsFor(hasWebsite: boolean, files: number, progress: CreateProgress, k: KnowledgeProgress | undefined) {
  const out: StepView[] = [
    { step: "agent", title: "Setting up your agent", detail: "A private draft only you can see" },
  ];
  if (hasWebsite)
    out.push({
      step: "website",
      title: "Reading your website",
      detail: k ? `${plural(k.pagesRead, "page", "pages")} read of ${k.pagesFound} found` : "Finding every page",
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
    });
  if (hasWebsite || files > 0)
    out.push({
      step: "learning",
      title: "Learning your business",
      detail: "Indexing and embedding everything it read, in Arabic and English",
    });
  out.push({ step: "draft", title: "Writing your agent", detail: "Its instructions, specialists, greeting and tests" });
  return out;
}

const ORDER: CreateStep[] = ["agent", "website", "files", "learning", "draft"];

type StepState = "waiting" | "working" | "done";

/**
 * Where each step really is. Reading the website and the files goes on while the next steps start
 * (indexing runs in the background), so a step is done only when its own counters say so, not
 * when the pipeline has moved past it.
 */
export function stepState(step: CreateStep, progress: CreateProgress, k: KnowledgeProgress | undefined): StepState {
  const at = ORDER.indexOf(progress.step);
  const mine = ORDER.indexOf(step);
  if (mine > at) return "waiting";
  const reading = progress.step === "website" || progress.step === "files" || progress.step === "learning";
  if (step === "website") return reading && !(k?.settled ?? false) ? "working" : "done";
  if (step === "files") {
    if (progress.step === "files") return "working";
    return reading && k !== undefined && !k.settled && k.filesRead < k.files ? "working" : "done";
  }
  return mine === at ? "working" : "done";
}

/** The build in progress: the steps on one side, the agent taking shape on the other. */
function BuildView({
  steps,
  progress,
  knowledge,
}: {
  steps: StepView[];
  progress: CreateProgress;
  knowledge: KnowledgeProgress | undefined;
}) {
  const states = steps.map((s) => stepState(s.step, progress, knowledge));
  const visible = steps.filter((_, i) => states[i] !== "waiting");
  const done = states.filter((x) => x === "done").length;
  const percent = Math.round(((done + 0.5) / steps.length) * 100);
  return (
    <section aria-label="Building your agent" className="wk-vibe-build">
      <div className="flex min-w-0 flex-1 flex-col gap-8">
        <div className="flex flex-col gap-3">
          <span className="wk-vibe-eyebrow">
            <Sparkle className="size-icon" weight="fill" aria-hidden="true" />
            Building
          </span>
          <h1 className="text-display font-semibold text-primary">Your agent is taking shape</h1>
          <p className="text-content text-secondary">
            Stay here or not: it keeps going, and opens in a test chat when it is ready.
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
        <ol className="flex flex-col gap-2">
          {visible.map((s) => {
            const current = stepState(s.step, progress, knowledge) === "working";
            return (
              <li key={s.step} className={`wk-vibe-step ${current ? "wk-vibe-step-current" : ""}`}>
                <span className="wk-vibe-step-icon" aria-hidden="true">
                  {current ? (
                    <CircleNotch className="wk-spin size-icon-lg" weight="bold" />
                  ) : (
                    <Check className="size-icon-lg" weight="bold" />
                  )}
                </span>
                <span className="flex min-w-0 flex-col gap-1">
                  <span className="text-content font-medium text-primary">{s.title}</span>
                  <span className="text-body tabular-nums text-secondary">{s.detail}</span>
                </span>
              </li>
            );
          })}
        </ol>
        {knowledge && knowledge.failed.length > 0 ? (
          <Banner tone="warning" title="Some sources could not be read">
            <span dir="auto">
              {knowledge.failed.join(", ")}. The agent is built from the rest; you can retry them in Knowledge.
            </span>
          </Banner>
        ) : null}
      </div>
      <div className="wk-vibe-stage" aria-hidden="true">
        <div className="wk-vibe-core">
          <span className="wk-vibe-orbit" />
          <span className="wk-vibe-orbit wk-vibe-orbit-2" />
          <span className="wk-vibe-core-tile">
            <Robot className="size-tile" weight="duotone" />
          </span>
        </div>
        <div className="wk-vibe-counters">
          <div>
            <span className="wk-vibe-count">{knowledge?.pagesRead ?? 0}</span>
            <span className="text-small text-tertiary">pages read</span>
          </div>
          <div>
            <span className="wk-vibe-count">{knowledge?.filesRead ?? 0}</span>
            <span className="text-small text-tertiary">files read</span>
          </div>
          <div>
            <span className="wk-vibe-count">{done}</span>
            <span className="text-small text-tertiary">of {steps.length} steps</span>
          </div>
        </div>
      </div>
    </section>
  );
}

export function CreateAgent({ workspaceId, initialDescription }: { workspaceId: string; initialDescription?: string }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const models = useModels(workspaceId);
  const workspace = useWorkspace(workspaceId);
  const [description, setDescription] = useState(initialDescription ?? "");
  const [website, setWebsite] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [progress, setProgress] = useState<CreateProgress | undefined>(undefined);
  const [knowledge, setKnowledge] = useState<KnowledgeProgress | undefined>(undefined);
  const [failure, setFailure] = useState<CreateFailed | undefined>(undefined);
  const [dragging, setDragging] = useState(false);
  const picker = useRef<HTMLInputElement>(null);

  const site = normaliseWebsite(website);
  const siteInvalid = website.trim().length > 0 && site === undefined;
  const hasSources = site !== undefined || files.length > 0;
  const valid = !siteInvalid && (hasSources || description.trim().length >= 20);
  const working = progress !== undefined && failure === undefined;
  const agentModel =
    (workspace.data?.settings as { defaultModel?: string } | undefined)?.defaultModel ?? DEFAULT_AGENT_MODEL;
  // Checked before anything is created, so a missing key never leaves a half-made agent behind.
  const missing = missingKeys(models.data ?? [], agentModel, hasSources);
  const blocked = models.isPending || hasMissingKeys(missing);
  const waitingForKey = !models.isPending && hasMissingKeys(missing);
  const refetchModels = models.refetch;
  // Model settings open in another tab; coming back must show the key just added.
  useEffect(() => {
    if (!waitingForKey) return;
    const onFocus = () => void refetchModels();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [waitingForKey, refetchModels]);

  const addFiles = (list: FileList | null) => {
    if (!list) return;
    setFiles((current) => [...current, ...Array.from(list)].slice(0, MAX_FILES));
  };
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    addFiles(e.dataTransfer.files);
  };
  const addPurpose = (text: string) =>
    setDescription((d) => (d.includes(text) ? d : `${d.trim()}${d.trim() ? " " : ""}${text}`));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!valid || working || blocked) return;
    setFailure(undefined);
    try {
      const { botId } = await createAgentFrom({
        workspaceId,
        description: description.trim(),
        ...(site ? { website: site } : {}),
        files,
        models: models.data ?? [],
        onProgress: (p) => {
          setProgress(p);
          if (p.knowledge) setKnowledge(p.knowledge);
        },
      });
      void qc.invalidateQueries({ queryKey: agentKeys.list(workspaceId) });
      // Vibe, then talk to it (ADR-081 §10).
      await navigate({ to: "/w/$workspaceId/b/$botId/test", params: { workspaceId, botId } });
    } catch (error) {
      setFailure(error instanceof CreateFailed ? error : new CreateFailed(undefined, "agent", error));
    }
  };

  const steps = stepsFor(site !== undefined, files.length, progress ?? { step: "agent" }, knowledge);

  return (
    <AppShell
      title={
        <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-3">
          <Link to="/w/$workspaceId" params={{ workspaceId }} className="text-secondary hover:text-primary">
            Home
          </Link>
          <span aria-hidden="true" className="text-tertiary">
            /
          </span>
          <span className="text-primary">New agent</span>
        </nav>
      }
      workspaceId={workspaceId}
      active="Home"
    >
      {working && progress ? (
        <div className="wk-section-enter mx-auto w-full max-w-page px-10 pb-11 pt-10">
          <BuildView steps={steps} progress={progress} knowledge={knowledge} />
        </div>
      ) : (
        <form
          onSubmit={(e) => void submit(e)}
          className="wk-section-enter mx-auto flex w-full max-w-chat-column flex-col gap-9 px-9 pb-11 pt-10"
        >
          <div className="flex flex-col gap-4">
            <span className="wk-vibe-eyebrow">
              <Sparkle className="size-icon" weight="fill" aria-hidden="true" />
              Vibe your AI agent
            </span>
            <h1 className="text-display font-semibold text-primary">Build an agent that knows your business</h1>
            <p className="text-content text-secondary">
              Add your website and your documents. It reads every page, learns your company and gives you an agent to
              talk to in minutes.
            </p>
          </div>

          {waitingForKey ? (
            <Banner tone="warning" title="Add a model key first">
              <span className="flex flex-col gap-3">
                <span>
                  {missing.chat
                    ? `The agent writes its replies with ${PROVIDER_NAMES[missing.chat] ?? missing.chat}, and this workspace has no key for it. `
                    : ""}
                  {missing.embedding ? "Reading your website and files needs an embedding key, such as OpenAI. " : ""}
                  Add the key in Models, then come back: what you entered here stays.
                </span>
                <span>
                  <Button
                    type="button"
                    size="compact"
                    onClick={() =>
                      window.open(`/w/${encodeURIComponent(workspaceId)}/settings/models`, "_blank", "noopener")
                    }
                  >
                    Open Models
                  </Button>
                </span>
              </span>
            </Banner>
          ) : null}

          <div className="wk-vibe-card">
            <label className="flex flex-col gap-3">
              <span className="text-body font-medium text-primary">Your website</span>
              <span className={`wk-search ${siteInvalid ? "border-error" : ""}`}>
                <Globe className="size-icon-lg shrink-0 text-tertiary" aria-hidden="true" />
                <input
                  value={website}
                  onChange={(e) => setWebsite(e.target.value)}
                  inputMode="url"
                  autoComplete="url"
                  placeholder="yourcompany.com"
                  className="min-w-0 flex-1 bg-transparent text-content text-primary outline-none placeholder:text-tertiary"
                />
              </span>
              <span className={`text-small ${siteInvalid ? "text-error" : "text-tertiary"}`}>
                {siteInvalid
                  ? "Enter a website address, like engosoft.com."
                  : "Every page on your site is read and kept up to date. Pages your robots.txt blocks are skipped."}
              </span>
            </label>

            <div className="flex flex-col gap-3">
              <span className="text-body font-medium text-primary">Your documents</span>
              {/* The drop zone; the button and the hidden input are the keyboard path to the same files. */}
              {/* biome-ignore lint/a11y/noStaticElementInteractions: dropping is a pointer-only shortcut for Choose files. */}
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={onDrop}
                className={`wk-vibe-drop ${dragging ? "wk-vibe-drop-active" : ""}`}
              >
                <UploadSimple className="size-icon-lg text-secondary" aria-hidden="true" />
                <span className="text-body text-secondary">
                  Drop catalogues, price lists, policies and FAQs here, or
                </span>
                <Button type="button" size="compact" onClick={() => picker.current?.click()}>
                  Choose files
                </Button>
                <input
                  ref={picker}
                  type="file"
                  multiple
                  accept={ACCEPT}
                  className="sr-only"
                  onChange={(e) => addFiles(e.target.files)}
                />
              </div>
              {files.length > 0 ? (
                <ul className="flex flex-col gap-2">
                  {files.map((f, i) => (
                    <li
                      key={`${f.name}-${f.size}-${f.lastModified}`}
                      className="flex items-center gap-4 rounded-md bg-subtle px-4 py-3"
                    >
                      <FileText className="size-icon-lg shrink-0 text-secondary" aria-hidden="true" />
                      <span dir="auto" className="min-w-0 flex-1 truncate text-body text-primary">
                        {f.name}
                      </span>
                      <span className="text-small tabular-nums text-tertiary">
                        {Math.max(1, Math.round(f.size / 1024)).toLocaleString("en")} KB
                      </span>
                      <button
                        type="button"
                        aria-label={`Remove ${f.name}`}
                        onClick={() => setFiles((all) => all.filter((_, j) => j !== i))}
                        className="rounded-sm p-1 text-tertiary hover:text-primary"
                      >
                        <X className="size-icon" aria-hidden="true" />
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>

            <label className="flex flex-col gap-3">
              <span className="text-body font-medium text-primary">
                What should it do? <span className="font-normal text-tertiary">Optional</span>
              </span>
              <textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                rows={3}
                dir="auto"
                maxLength={8000}
                placeholder={DEFAULT_PURPOSE}
                className="wk-vibe-textarea"
              />
            </label>
            <div className="flex flex-wrap gap-3">
              {PURPOSES.map((p) => (
                <button
                  key={p.label}
                  type="button"
                  aria-pressed={description.includes(p.text)}
                  onClick={() => addPurpose(p.text)}
                  className="wk-vibe-chip"
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          {failure ? (
            <Banner tone="error" title={failure.message}>
              <span className="flex flex-col gap-3">
                <span>
                  {failure.step === "draft"
                    ? "The agent and its knowledge were created; writing it did not finish. Open it and use Ask AI, or try again."
                    : failure.step === "agent"
                      ? "Nothing was created. Check your connection and try again."
                      : "The agent was created, but reading its sources did not finish. Open it and add them in Knowledge."}
                </span>
                {failure.botId ? (
                  <span>
                    <Button
                      type="button"
                      size="compact"
                      onClick={() =>
                        void navigate({
                          to: "/w/$workspaceId/b/$botId",
                          params: { workspaceId, botId: failure.botId as string },
                        })
                      }
                    >
                      Open the agent
                    </Button>
                  </span>
                ) : null}
              </span>
            </Banner>
          ) : null}

          <div className="flex items-center justify-between gap-6">
            <span className="flex items-center gap-3 text-small text-tertiary">
              {hasSources ? null : (
                <>
                  <WarningCircle className="size-icon" aria-hidden="true" />
                  Add a website or documents so it can answer about your business.
                </>
              )}
            </span>
            <Button variant="primary" size="large" type="submit" disabled={!valid || blocked}>
              Build my agent
              <ArrowRight className="size-icon-lg" weight="bold" />
            </Button>
          </div>
        </form>
      )}
    </AppShell>
  );
}
