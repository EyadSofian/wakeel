import { useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { DEFAULT_AGENT_MODEL } from "@wakeel/contracts";
import { Banner, Button, Field, Input, Textarea, WakeelkIcon } from "@wakeel/ui";
import { Check, FileText, Loader, X } from "lucide-react";
import { type DragEvent, type FormEvent, useRef, useState } from "react";
import { useModels } from "../api/models";
import { useWorkspace } from "../api/queries";
import { AppShell } from "../shell/AppShell";
import { agentKeys } from "./api";
import {
  CreateFailed,
  type CreateProgress,
  type CreateStep,
  createAgentFrom,
  hasMissingKeys,
  missingKeys,
} from "./create";

/**
 * Create (ADR-079 §3): describe the agent in your own words, drop in what it should know, and get a
 * complete agent to review: instructions, knowledge, specialists and test questions. Nothing about
 * agents needs to be known first; everything made here can be changed on the Build screen.
 */

const ACCEPT = ".pdf,.docx,.doc,.pptx,.xlsx,.csv,.txt,.md,.html";
const MAX_FILES = 20;

const STEPS: { step: CreateStep; label: string }[] = [
  { step: "agent", label: "Creating the agent" },
  { step: "upload", label: "Adding your files to its knowledge" },
  { step: "draft", label: "Writing its instructions, specialists and tests" },
];

const PROVIDER_NAMES: Record<string, string> = { openai: "OpenAI", anthropic: "Anthropic", google: "Google" };

const EXAMPLES = [
  "A customer service agent for our engineering training academy. It answers questions about courses, prices and dates in Egyptian Arabic, and passes the chat to a sales person when someone wants to register.",
  "An internal HR assistant that answers employees' questions about leave, payroll dates and policies from our handbook, in Arabic or English.",
];

export function CreateAgent({ workspaceId }: { workspaceId: string }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const models = useModels(workspaceId);
  const [description, setDescription] = useState("");
  const [name, setName] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [progress, setProgress] = useState<CreateProgress | undefined>(undefined);
  const [failure, setFailure] = useState<CreateFailed | undefined>(undefined);
  const [dragging, setDragging] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const workspace = useWorkspace(workspaceId);
  const working = progress !== undefined && failure === undefined;
  const valid = description.trim().length >= 20;
  const agentModel =
    (workspace.data?.settings as { defaultModel?: string } | undefined)?.defaultModel ?? DEFAULT_AGENT_MODEL;
  // Checked before anything is created, so a missing key never leaves a half-made agent behind.
  const missing = missingKeys(models.data ?? [], agentModel, files.length > 0);
  const blocked = models.isPending || hasMissingKeys(missing);

  const addFiles = (list: FileList | null) => {
    if (!list) return;
    setFiles((current) => [...current, ...Array.from(list)].slice(0, MAX_FILES));
  };
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    addFiles(e.dataTransfer.files);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!valid || working || blocked) return;
    setFailure(undefined);
    try {
      const { botId } = await createAgentFrom({
        workspaceId,
        description: description.trim(),
        name,
        files,
        models: models.data ?? [],
        onProgress: setProgress,
      });
      void qc.invalidateQueries({ queryKey: agentKeys.list(workspaceId) });
      await navigate({ to: "/w/$workspaceId/b/$botId", params: { workspaceId, botId } });
    } catch (error) {
      setFailure(error instanceof CreateFailed ? error : new CreateFailed(undefined, "agent", error));
    }
  };

  const reached = (step: CreateStep) =>
    STEPS.findIndex((s) => s.step === step) <= STEPS.findIndex((s) => s.step === progress?.step);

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
      <form
        onSubmit={(e) => void submit(e)}
        className="wk-section-enter mx-auto flex w-full max-w-chat-column flex-col gap-8 px-9 pb-11 pt-10"
      >
        <div className="flex flex-col gap-3">
          <h1 className="text-display text-primary">New agent</h1>
          <p className="text-content text-secondary">
            Describe what the agent should do, for whom and in which language. Add the documents it should answer from.
            You get a complete agent to test and change.
          </p>
        </div>

        {!models.isPending && hasMissingKeys(missing) ? (
          <Banner tone="warning" title="Add a model key first">
            <span className="flex flex-col gap-3">
              <span>
                {missing.chat
                  ? `The agent writes its replies with ${PROVIDER_NAMES[missing.chat] ?? missing.chat}, and this workspace has no key for it. `
                  : ""}
                {missing.embedding ? "Reading your files needs an embedding key, such as OpenAI. " : ""}
                Add the key in Settings, then come back: what you wrote here stays.
              </span>
              <span>
                <Button
                  type="button"
                  size="compact"
                  onClick={() =>
                    window.open(`/w/${encodeURIComponent(workspaceId)}/settings/models`, "_blank", "noopener")
                  }
                >
                  Open model settings
                </Button>
              </span>
            </span>
          </Banner>
        ) : null}

        <Field
          label="What should the agent do?"
          help="A few sentences are enough. Say who it talks to, what it answers, its tone, and when a person should take over."
          error={description.length > 0 && !valid ? "Write at least a full sentence." : undefined}
        >
          {(c) => (
            <Textarea
              className="field-sizing-fixed"
              {...c}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={7}
              dir="auto"
              disabled={working}
              placeholder={EXAMPLES[0]}
              maxLength={8000}
            />
          )}
        </Field>
        {description.length === 0 ? (
          <div className="flex flex-col gap-3">
            <span className="text-small text-tertiary">Start from an example</span>
            {EXAMPLES.map((example) => (
              <button
                key={example}
                type="button"
                onClick={() => setDescription(example)}
                className="rounded-md border border-hairline bg-surface px-5 py-4 text-start text-body text-secondary hover:border-strong hover:text-primary"
              >
                {example}
              </button>
            ))}
          </div>
        ) : null}

        <div className="flex flex-col gap-2">
          <span className="text-body font-medium text-primary">What should it know?</span>
          <p className="text-small text-secondary">
            Course catalogues, price lists, policies, FAQs. Up to 20 files; you can add web pages and text later in
            Knowledge.
          </p>
          {/* The drop zone; the button and the hidden input are the keyboard path to the same files. */}
          {/* biome-ignore lint/a11y/noStaticElementInteractions: dropping is a pointer-only shortcut for Choose files. */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={onDrop}
            className={`flex flex-col items-center gap-4 rounded-md border border-dashed px-6 py-8 text-center ${dragging ? "border-accent bg-accent-subtle" : "border-strong bg-surface"}`}
          >
            <WakeelkIcon name="upload" className="size-icon-lg text-secondary" />
            <p className="text-body text-secondary">Drop files here, or</p>
            <Button type="button" size="compact" onClick={() => picker.current?.click()} disabled={working}>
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
            <ul className="mt-4 flex flex-col gap-2">
              {files.map((f, i) => (
                <li
                  key={`${f.name}-${f.size}-${f.lastModified}`}
                  className="flex items-center gap-4 rounded-sm bg-subtle px-4 py-3"
                >
                  <FileText className="size-icon shrink-0 text-secondary" strokeWidth={1.75} aria-hidden="true" />
                  <span dir="auto" className="min-w-0 flex-1 truncate text-body text-primary">
                    {f.name}
                  </span>
                  <span className="text-small tabular-nums text-tertiary">
                    {Math.max(1, Math.round(f.size / 1024)).toLocaleString("en")} KB
                  </span>
                  <button
                    type="button"
                    aria-label={`Remove ${f.name}`}
                    disabled={working}
                    onClick={() => setFiles((all) => all.filter((_, j) => j !== i))}
                    className="rounded-xs p-1 text-tertiary hover:text-primary"
                  >
                    <X className="size-icon-sm" strokeWidth={1.75} aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>

        <Field label="Name" help="Optional. The agent suggests one from your description.">
          {(c) => (
            <Input
              {...c}
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={80}
              dir="auto"
              disabled={working}
            />
          )}
        </Field>

        {failure ? (
          <Banner tone="error" title={failure.message}>
            <span className="flex flex-col gap-3">
              <span>
                {failure.step === "draft"
                  ? "The agent and its files were created; drafting it did not finish. Open it and use “Ask for a change”, or try again."
                  : failure.step === "upload"
                    ? "The agent was created, but some files were not added. Open it and add them in Knowledge."
                    : "Nothing was created. Check your connection and try again."}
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

        {progress && !failure ? (
          <ol
            aria-label="Progress"
            className="flex flex-col gap-3 rounded-md border border-hairline bg-surface px-6 py-5"
          >
            {STEPS.filter((s) => s.step !== "upload" || files.length > 0).map((s) => {
              const current = progress.step === s.step;
              const done = reached(s.step) && !current;
              return (
                <li
                  key={s.step}
                  className={`flex items-center gap-4 text-body ${reached(s.step) ? "text-primary" : "text-tertiary"}`}
                >
                  {done ? (
                    <Check className="size-icon text-success" strokeWidth={2} aria-hidden="true" />
                  ) : current ? (
                    <Loader className="wk-spin size-icon text-accent-text" strokeWidth={2} aria-hidden="true" />
                  ) : (
                    <span className="size-icon" aria-hidden="true" />
                  )}
                  <span>
                    {s.label}
                    {current && s.step === "upload" ? ` (${progress.uploaded ?? 0} of ${files.length})` : ""}
                    {current && s.step === "draft" ? " · usually 15 to 40 seconds" : ""}
                  </span>
                </li>
              );
            })}
          </ol>
        ) : null}

        <div className="flex justify-end gap-4">
          <Button
            type="button"
            onClick={() => void navigate({ to: "/w/$workspaceId", params: { workspaceId } })}
            disabled={working}
          >
            Cancel
          </Button>
          <Button variant="primary" size="large" type="submit" disabled={!valid || working || blocked}>
            {working ? "Creating…" : "Create agent"}
          </Button>
        </div>
      </form>
    </AppShell>
  );
}
