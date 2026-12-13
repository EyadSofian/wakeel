import { ArrowRight, ChatCircleText, Files, Globe, Sparkle, WarningCircle } from "@phosphor-icons/react";
import { useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { DEFAULT_AGENT_MODEL } from "@wakeel/contracts/browser";
import { Banner, Button, DashboardHeader, DashboardPage, TypeTile } from "@wakeel/ui";
import { type FormEvent, useRef, useState } from "react";
import { ApiError } from "../api/client";
import { useModels } from "../api/models";
import { useWorkspace } from "../api/queries";
import { type MessageKey, useLocale } from "../i18n";
import { AppShell } from "../shell/AppShell";
import { agentKeys } from "./api";
import {
  CreateFailed,
  type CreateProgress,
  createAgentFrom,
  hasUnavailableModels,
  type KnowledgeProgress,
  NoEmbeddingModel,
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

/**
 * One-tap purposes; each adds its sentence to "What should it do?", in the builder's language, since
 * the sentence becomes their own description of the agent.
 */
const PURPOSES = [
  { label: "agentsHome.create.chip.answer", text: "agentsHome.create.chip.answerText" },
  { label: "agentsHome.create.chip.leads", text: "agentsHome.create.chip.leadsText" },
  { label: "agentsHome.create.chip.book", text: "agentsHome.create.chip.bookText" },
  { label: "agentsHome.create.chip.support", text: "agentsHome.create.chip.supportText" },
  { label: "agentsHome.create.chip.egyptian", text: "agentsHome.create.chip.egyptianText" },
] as const satisfies readonly { label: MessageKey; text: MessageKey }[];

export function CreateAgent({ workspaceId, initialDescription }: { workspaceId: string; initialDescription?: string }) {
  const navigate = useNavigate();
  const locale = useLocale();
  const { t } = locale;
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
        knowledgeName: t("agentsHome.create.knowledgeName"),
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

  const steps = stepsFor(site !== undefined, files.length, progress ?? { step: "agent" }, knowledge, locale);
  // A problem the api wrote is already in the builder's language; one written here is translated.
  const failureTitle =
    failure === undefined
      ? ""
      : failure.cause instanceof NoEmbeddingModel
        ? t("agentsHome.create.noEmbedding")
        : failure.cause instanceof ApiError
          ? failure.message
          : t("agentsHome.create.failed");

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
          className="wk-halo-backdrop mx-auto flex w-full max-w-chat-column flex-col gap-8 px-9 pb-11 pt-9"
        >
          <DashboardHeader
            crumbsLabel={t("build.breadcrumb.label")}
            crumbs={[
              <Link key="agents" to="/w/$workspaceId" params={{ workspaceId }}>
                {t("agentsHome.create.crumbAgents")}
              </Link>,
              <span key="new" className="inline-flex items-center gap-2">
                <Sparkle className="size-icon text-accent-text" weight="fill" aria-hidden="true" />
                {t("agentsHome.create.crumbVibe")}
              </span>,
            ]}
            title={t("agentsHome.create.title")}
            description={t("agentsHome.create.description")}
          />

          {modelsDown ? (
            <Banner tone="warning" title={t("agentsHome.create.modelsDown.title")}>
              <span className="flex flex-col gap-3">
                <span>
                  {unavailable.chat ? t("agentsHome.create.modelsDown.chat", { model: unavailable.chat }) : ""}
                  {unavailable.embedding ? t("agentsHome.create.modelsDown.embedding") : ""}
                  {t("agentsHome.create.modelsDown.detail")}
                </span>
                <span>
                  <Button type="button" size="compact" onClick={() => void models.refetch()}>
                    {t("agentsHome.create.tryAgain")}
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
                  {t("agentsHome.create.website")}{" "}
                  <span className="font-normal text-tertiary">{t("agentsHome.create.optional")}</span>
                </span>
              </span>
              <span className={`wk-search wk-glow-focus ${siteInvalid ? "border-error" : ""}`}>
                <Globe className="size-icon-lg shrink-0 text-tertiary" aria-hidden="true" />
                <input
                  value={website}
                  onChange={(e) => setWebsite(e.target.value)}
                  inputMode="url"
                  autoComplete="url"
                  placeholder={t("agentsHome.create.websitePlaceholder")}
                  className="min-w-0 flex-1 bg-transparent text-content text-primary outline-none placeholder:text-tertiary"
                />
              </span>
              <span className={`text-small ${siteInvalid ? "text-error" : "text-tertiary"}`}>
                {t(siteInvalid ? "agentsHome.create.websiteInvalid" : "agentsHome.create.websiteHint")}
              </span>
            </label>

            <div className="wk-vibe-field">
              <span className="wk-vibe-field__head">
                <TypeTile icon={<Files weight="duotone" />} tone="ink" size="sm" />
                <span className="text-body font-semibold text-primary">
                  {t("agentsHome.create.documents")}{" "}
                  <span className="font-normal text-tertiary">{t("agentsHome.create.optional")}</span>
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
                  {t("agentsHome.create.purpose")}{" "}
                  <span className="font-normal text-tertiary">{t("agentsHome.create.optional")}</span>
                </span>
              </span>
              <textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                rows={3}
                dir="auto"
                maxLength={8000}
                placeholder={t("agentsHome.create.purposePlaceholder")}
                className="wk-vibe-textarea"
              />
            </label>
            <div className="flex flex-wrap gap-3">
              {PURPOSES.map((p) => (
                <button
                  key={p.label}
                  type="button"
                  aria-pressed={description.includes(t(p.text))}
                  onClick={() => addPurpose(t(p.text))}
                  className="wk-vibe-chip"
                >
                  {t(p.label)}
                </button>
              ))}
            </div>
          </div>

          {failure ? (
            <Banner tone="error" title={failureTitle}>
              <span className="flex flex-col gap-3">
                <span>
                  {t(
                    failure.step === "draft"
                      ? "agentsHome.create.failed.draft"
                      : failure.step === "agent"
                        ? "agentsHome.create.failed.agent"
                        : "agentsHome.create.failed.sources",
                  )}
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
                      {t("agentsHome.create.openAgent")}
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
                  {t("agentsHome.create.needOne")}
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
              {t("agentsHome.create.submit")}
              <ArrowRight className="size-icon-lg" weight="bold" />
            </Button>
          </div>
        </form>
      )}
    </AppShell>
  );
}
