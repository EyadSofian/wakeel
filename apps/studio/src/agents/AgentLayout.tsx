import {
  ArrowsOut,
  ChatsCircle,
  CloudCheck,
  DotsThreeVertical,
  PaperPlaneTilt,
  Play,
  PlugsConnected,
  Trash,
} from "@phosphor-icons/react";
import { useQueryClient } from "@tanstack/react-query";
import { Outlet, useNavigate } from "@tanstack/react-router";
import { Banner, Button, Dialog, Field, Input, Skeleton, Textarea, WakeelkIcon } from "@wakeel/ui";
import { type FormEvent, useEffect, useState } from "react";
import { useWorkspace } from "../api/queries";
import { AppShell } from "../shell/AppShell";
import { Menu, MenuItem } from "../shell/Menu";
import { ProblemBanner } from "../shell/ProblemBanner";
import { ArchiveAgentDialog } from "./ArchiveAgent";
import { agentKeys, loadAgentDraft, saveAgentDraft, usePublishAgent } from "./api";
import { savedAgo } from "./build-model";
import { type AgentStore, AgentStoreContext, createAgentStore, type SaveState, useAgent } from "./store";

/**
 * One agent (ADR-079 §3): loads its draft once into the store that Build, Test and Runs share, so
 * autosave keeps running while the builder moves between them. Leaving the page saves first.
 */
export function AgentLayout({ workspaceId, botId }: { workspaceId: string; botId: string }) {
  const [state, setState] = useState<{ store: AgentStore } | { error: unknown } | "loading">("loading");

  useEffect(() => {
    let cancelled = false;
    let store: AgentStore | undefined;
    loadAgentDraft(workspaceId, botId).then(
      (view) => {
        if (cancelled) return;
        store = createAgentStore(view, {
          save: (rev, spec) => saveAgentDraft(workspaceId, botId, rev, spec),
          reload: () => loadAgentDraft(workspaceId, botId),
        });
        setState({ store });
      },
      (error: unknown) => !cancelled && setState({ error }),
    );
    const beforeUnload = (e: BeforeUnloadEvent) => {
      const save = store?.getState().save;
      if (save === "pending" || save === "saving") {
        void store?.getState().flush();
        e.preventDefault();
      }
    };
    window.addEventListener("beforeunload", beforeUnload);
    return () => {
      cancelled = true;
      window.removeEventListener("beforeunload", beforeUnload);
      void store?.getState().flush();
    };
  }, [workspaceId, botId]);

  if (state === "loading") {
    return (
      <AppShell title="Agent" workspaceId={workspaceId} botId={botId} active="Build">
        <div className="flex flex-col gap-6 p-9" role="status" aria-busy="true" aria-label="Loading the agent">
          <Skeleton className="h-6 w-12" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-full" />
        </div>
      </AppShell>
    );
  }
  if ("error" in state) {
    return (
      <AppShell title="Agent" workspaceId={workspaceId} botId={botId} active="Build">
        <div className="p-9">
          <ProblemBanner error={state.error} />
        </div>
      </AppShell>
    );
  }
  return (
    <AgentStoreContext.Provider value={state.store}>
      <Outlet />
    </AgentStoreContext.Provider>
  );
}

function saveLabel(
  save: SaveState,
  savedAt: number | undefined,
  now: number,
): { text: string; tone: "quiet" | "warning" | "error" } {
  if (save === "saved") return { text: savedAgo(savedAt, now), tone: "quiet" };
  if (save === "pending" || save === "saving") return { text: "Saving…", tone: "quiet" };
  if (save === "invalid") return { text: "Not saved: fix the highlighted fields", tone: "warning" };
  return { text: `Not saved: ${save.error}`, tone: "error" };
}

/** Re-renders every 30 s, so "Saved n min ago" stays true. */
function useMinuteClock(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, []);
  return now;
}

/**
 * The top bar's end side on every agent screen (ADR-089): the save line, an outlined Test button,
 * Publish, and a more menu with the agent's other pages.
 */
export function AgentActions({
  workspaceId,
  botId,
  onTest,
}: {
  workspaceId: string;
  botId: string;
  /** Opens Build's test dock; without it Test goes to the full-screen test page. */
  onTest?: () => void;
}) {
  const save = useAgent((s) => s.save);
  const savedAt = useAgent((s) => s.savedAt);
  const navigate = useNavigate();
  const now = useMinuteClock();
  const [publishing, setPublishing] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const name = useAgent((s) => s.spec.name);
  const live = useAgent((s) => s.publishedVersionId !== null);
  const canManage = useWorkspace(workspaceId).data?.permissions.includes("bot.delete") ?? false;
  const label = saveLabel(save, savedAt, now);
  const go = (
    to: "/w/$workspaceId/b/$botId/test" | "/w/$workspaceId/b/$botId/runs" | "/w/$workspaceId/b/$botId/connections",
  ) => void navigate({ to, params: { workspaceId, botId } });
  return (
    <>
      <span
        role="status"
        className={[
          "flex items-center gap-3 text-small",
          label.tone === "error" ? "text-error" : label.tone === "warning" ? "text-warning" : "text-tertiary",
        ].join(" ")}
      >
        {label.tone === "quiet" ? <CloudCheck className="size-icon-lg" aria-hidden="true" /> : null}
        {label.text}
      </span>
      <Button
        icon={<Play className="size-icon" weight="fill" />}
        onClick={() => (onTest ? onTest() : go("/w/$workspaceId/b/$botId/test"))}
      >
        Test
      </Button>
      <Button
        variant="primary"
        icon={<PaperPlaneTilt className="wk-flip-rtl size-icon" weight="fill" />}
        onClick={() => setPublishing(true)}
        disabled={save === "invalid"}
      >
        Publish
      </Button>
      <Menu
        label="More actions"
        align="end"
        triggerClassName="flex size-control items-center justify-center rounded-md text-secondary transition-colors hover:bg-subtle hover:text-primary"
        trigger={<DotsThreeVertical className="size-icon-lg" weight="bold" aria-hidden="true" />}
      >
        {(close) => (
          <>
            <MenuItem
              icon={<ArrowsOut />}
              onSelect={() => {
                close();
                go("/w/$workspaceId/b/$botId/test");
              }}
            >
              Full-screen test
            </MenuItem>
            <MenuItem
              icon={<ChatsCircle />}
              onSelect={() => {
                close();
                go("/w/$workspaceId/b/$botId/runs");
              }}
            >
              Conversations
            </MenuItem>
            <MenuItem
              icon={<PlugsConnected />}
              onSelect={() => {
                close();
                go("/w/$workspaceId/b/$botId/connections");
              }}
            >
              Integrations
            </MenuItem>
            {canManage ? (
              <>
                <hr className="my-2 border-hairline" />
                <MenuItem
                  icon={<Trash />}
                  tone="danger"
                  onSelect={() => {
                    close();
                    setArchiving(true);
                  }}
                >
                  Archive agent
                </MenuItem>
              </>
            ) : null}
          </>
        )}
      </Menu>
      <PublishDialog workspaceId={workspaceId} botId={botId} open={publishing} onOpenChange={setPublishing} />
      {archiving ? (
        <ArchiveAgentDialog
          workspaceId={workspaceId}
          agent={{ botId, name }}
          live={live}
          onClose={() => setArchiving(false)}
          onArchived={() => void navigate({ to: "/w/$workspaceId", params: { workspaceId } })}
        />
      ) : null}
    </>
  );
}

function PublishDialog({
  workspaceId,
  botId,
  open,
  onOpenChange,
}: {
  workspaceId: string;
  botId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const publish = usePublishAgent(workspaceId, botId);
  const navigate = useNavigate();
  const flush = useAgent((s) => s.flush);
  const setPublished = useAgent((s) => s.setPublished);
  const qc = useQueryClient();
  const [label, setLabel] = useState("");
  const [notes, setNotes] = useState("");
  const [done, setDone] = useState<number | undefined>(undefined);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    await flush();
    const version = await publish.mutateAsync({
      label: label.trim() || "New version",
      ...(notes.trim() ? { notes: notes.trim() } : {}),
    });
    setPublished(version.id);
    setDone(version.number);
    void qc.invalidateQueries({ queryKey: agentKeys.draft(workspaceId, botId) });
  };
  const close = (next: boolean) => {
    if (!next) {
      setDone(undefined);
      setLabel("");
      setNotes("");
      publish.reset();
    }
    onOpenChange(next);
  };

  return (
    <Dialog
      open={open}
      onOpenChange={close}
      title={done ? `Version ${done} is live` : "Publish the agent"}
      description={
        done
          ? "Live conversations move to it with their next message. Connect a channel in Connections to put it in front of customers."
          : "Publishing makes this draft the version live conversations use. You can keep editing the draft afterwards."
      }
      footer={
        done ? (
          <>
            <Button
              onClick={() => {
                close(false);
                void navigate({ to: "/w/$workspaceId/b/$botId/versions", params: { workspaceId, botId } });
              }}
            >
              View history
            </Button>
            <Button variant="primary" onClick={() => close(false)}>
              Done
            </Button>
          </>
        ) : (
          <>
            <Button onClick={() => close(false)}>Cancel</Button>
            <Button
              variant="primary"
              type="submit"
              form="publish-agent"
              disabled={publish.isPending}
              icon={<WakeelkIcon name="arrow" className="size-icon" />}
            >
              {publish.isPending ? "Publishing…" : "Publish"}
            </Button>
          </>
        )
      }
    >
      {done ? null : (
        <form
          id="publish-agent"
          onSubmit={(e) => void submit(e).catch(() => undefined)}
          className="flex flex-col gap-6"
        >
          {publish.error ? <ProblemBanner error={publish.error} /> : null}
          <Field label="Label" help="A few words people will recognise, for example “Ramadan offers”.">
            {(c) => (
              <Input
                {...c}
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                maxLength={80}
                placeholder="New version"
                dir="auto"
              />
            )}
          </Field>
          <Field label="Notes" help="What changed, for whoever reads the version list later.">
            {(c) => (
              <Textarea
                {...c}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                rows={3}
                maxLength={2000}
                dir="auto"
              />
            )}
          </Field>
        </form>
      )}
    </Dialog>
  );
}

/** Shown on every agent screen after a save found a newer draft. */
export function ConflictBanner() {
  const conflict = useAgent((s) => s.conflict);
  const dismiss = useAgent((s) => s.dismissConflict);
  if (!conflict) return null;
  return (
    <div className="px-6 pt-6">
      <Banner tone="warning" title="This agent was changed somewhere else">
        <span className="flex items-center justify-between gap-6">
          The newest draft is loaded; your last edit was not saved. Make it again if you still need it.
          <Button size="compact" onClick={dismiss}>
            Dismiss
          </Button>
        </span>
      </Banner>
    </div>
  );
}
