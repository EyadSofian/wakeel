import { ArrowRight, ChatCircleText, Files, Globe, Sparkle, WarningCircle } from "@phosphor-icons/react";
import { useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { DEFAULT_AGENT_MODEL } from "@wakeel/contracts";
import { Banner, Button, DashboardHeader, DashboardPage, TypeTile } from "@wakeel/ui";
import { type FormEvent, useRef, useState } from "react";
import { useModels } from "../api/models";
import { useWorkspace } from "../api/queries";
import { AppShell } from "../shell/AppShell";
import { agentKeys } from "./api";
import {
  CreateFailed,
  type CreateProgress,
  createAgentFrom,
  DEFAULT_PURPOSE,
  hasUnavailableModels,
  type KnowledgeProgress,
  normaliseWebsite,
  unavailableModels,
} from "./create";
import { KnowledgeDrop, MAX_FILES } from "./KnowledgeDrop";
import { stepsFor, VibeBuild } from "./VibeBuild";

/**
 * Vibe your agent (ADR-079 §3, ADR-081 §2). The person gives their website, their documents and,
 * if they like, a line about what the agent should do. The screen then turns into the build: every
 * line is a real step with real numbers (pages found and read, files read), and the agent opens in
 * the test chat when it is written. Nothing here needs to know what an agent is.
 */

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
  // "Write the agent now": read by the create flow before each wait, so it is a ref, not state.
  const proceed = useRef(false);
  const [proceeding, setProceeding] = useState(false);

  const site = normaliseWebsite(website);
  const siteInvalid = website.trim().length > 0 && site === undefined;
  const hasSources = site !== undefined || files.length > 0;
  const valid = !siteInvalid && (hasSources || description.trim().length >= 20);
  const working = progress !== undefined && failure === undefined;
  const agentModel =
    (workspace.data?.settings as { defaultModel?: string } | undefined)?.defaultModel ?? DEFAULT_AGENT_MODEL;
  // The platform provides every model (ADR-088). Checked before anything is created, so a model the
  // platform cannot serve right now never leaves a half-made agent behind.
  const unavailable = unavailableModels(models.data ?? [], agentModel, hasSources);
  const blocked = models.isPending || hasUnavailableModels(unavailable);
  const modelsDown = !models.isPending && hasUnavailableModels(unavailable);

  const addFiles = (list: File[]) => setFiles((current) => [...current, ...list].slice(0, MAX_FILES));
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
        proceed: () => proceed.current,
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
    <AppShell bar={false} workspaceId={workspaceId} active="Agents">
      {working && progress ? (
        <DashboardPage>
          <VibeBuild
            steps={steps}
            progress={progress}
            knowledge={knowledge}
            proceeding={proceeding}
            onProceed={() => {
              proceed.current = true;
              setProceeding(true);
            }}
          />
        </DashboardPage>
      ) : (
        <form
          onSubmit={(e) => void submit(e)}
          className="wk-section-enter wk-halo-backdrop mx-auto flex w-full max-w-chat-column flex-col gap-8 px-9 pb-11 pt-9"
        >
          <DashboardHeader
            crumbs={[
              <Link key="agents" to="/w/$workspaceId" params={{ workspaceId }}>
                Agents
              </Link>,
              <span key="new" className="inline-flex items-center gap-2">
                <Sparkle className="size-icon text-accent-text" weight="fill" aria-hidden="true" />
                Vibe your AI agent
              </span>,
            ]}
            title="Build an agent that knows your business"
            description="Add your website and your documents. It reads every page, learns your company and gives you an agent to talk to in minutes."
          />

          {modelsDown ? (
            <Banner tone="warning" title="Models are not available right now">
              <span className="flex flex-col gap-3">
                <span>
                  {unavailable.chat ? `${unavailable.chat} cannot answer at the moment. ` : ""}
                  {unavailable.embedding ? "Reading websites and files is paused for the moment. " : ""}
                  What you entered here stays. Try again in a few minutes, or contact support if this continues.
                </span>
                <span>
                  <Button type="button" size="compact" onClick={() => void models.refetch()}>
                    Try again
                  </Button>
                </span>
              </span>
            </Banner>
          ) : null}

          <div className="wk-vibe-card wk-glass-panel wk-glow-focus">
            <label className="wk-vibe-field">
              <span className="wk-vibe-field__head">
                <TypeTile icon={<Globe weight="duotone" />} tone="accent" size="sm" />
                <span className="text-body font-semibold text-primary">
                  Your website <span className="font-normal text-tertiary">Optional</span>
                </span>
              </span>
              <span className={`wk-search wk-glow-focus ${siteInvalid ? "border-error" : ""}`}>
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

            <div className="wk-vibe-field">
              <span className="wk-vibe-field__head">
                <TypeTile icon={<Files weight="duotone" />} tone="ink" size="sm" />
                <span className="text-body font-semibold text-primary">
                  Your documents <span className="font-normal text-tertiary">Optional</span>
                </span>
              </span>
              <KnowledgeDrop
                files={files}
                onAdd={addFiles}
                onRemove={(i) => setFiles((all) => all.filter((_, j) => j !== i))}
              />
            </div>

            <label className="wk-vibe-field">
              <span className="wk-vibe-field__head">
                <TypeTile icon={<ChatCircleText weight="duotone" />} tone="neutral" size="sm" />
                <span className="text-body font-semibold text-primary">
                  What should it do? <span className="font-normal text-tertiary">Optional</span>
                </span>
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
              {hasSources || description.trim().length >= 20 ? null : (
                <>
                  <WarningCircle className="size-icon" aria-hidden="true" />
                  Add any of the three: a website, documents, or a sentence about what it should do.
                </>
              )}
            </span>
            <Button
              variant="primary"
              size="large"
              type="submit"
              disabled={!valid || blocked}
              className={valid && !blocked ? "wk-glow" : ""}
            >
              Build my agent
              <ArrowRight className="size-icon-lg" weight="bold" />
            </Button>
          </div>
        </form>
      )}
    </AppShell>
  );
}
