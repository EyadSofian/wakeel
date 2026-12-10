import { useQueryClient } from "@tanstack/react-query";
import { Outlet } from "@tanstack/react-router";
import { Badge, Banner, Button, Dialog, Field, Input, Skeleton, Textarea, WakeelkIcon } from "@wakeel/ui";
import { type FormEvent, useEffect, useState } from "react";
import { AppShell } from "../shell/AppShell";
import { ProblemBanner } from "../shell/ProblemBanner";
import { agentKeys, loadAgentDraft, saveAgentDraft, usePublishAgent } from "./api";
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

function saveLabel(save: SaveState): { text: string; tone: "quiet" | "warning" | "error" } {
  if (save === "saved") return { text: "Saved", tone: "quiet" };
  if (save === "pending" || save === "saving") return { text: "Saving…", tone: "quiet" };
  if (save === "invalid") return { text: "Not saved: fix the highlighted fields", tone: "warning" };
  return { text: `Not saved: ${save.error}`, tone: "error" };
}

/** Save state and Publish, for the top bar of every agent screen. */
export function AgentActions({ workspaceId, botId }: { workspaceId: string; botId: string }) {
  const save = useAgent((s) => s.save);
  const published = useAgent((s) => s.publishedVersionId);
  const [publishing, setPublishing] = useState(false);
  const label = saveLabel(save);
  return (
    <>
      <span
        role="status"
        className={[
          "text-small",
          label.tone === "error" ? "text-error" : label.tone === "warning" ? "text-warning" : "text-tertiary",
        ].join(" ")}
      >
        {label.text}
      </span>
      {published ? <Badge tone="success">Live</Badge> : <Badge>Draft</Badge>}
      <Button variant="primary" onClick={() => setPublishing(true)} disabled={save === "invalid"}>
        Publish
      </Button>
      <PublishDialog workspaceId={workspaceId} botId={botId} open={publishing} onOpenChange={setPublishing} />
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
          <Button variant="primary" onClick={() => close(false)}>
            Done
          </Button>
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
