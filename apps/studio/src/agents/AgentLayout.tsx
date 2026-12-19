import { useQueryClient } from "@tanstack/react-query";
import { Outlet, useNavigate } from "@tanstack/react-router";
import { unconfirmedWriteTools } from "@wakeel/contracts/browser";
import { Badge, Banner, Button, Checkbox, Dialog, Field, Input, Skeleton, Textarea, WakeelkIcon } from "@wakeel/ui";
import { CloudCheck, EllipsisVertical, Maximize2, MessagesSquare, Play, PlugZap, Send, Trash2 } from "lucide-react";
import { type FormEvent, useEffect, useState } from "react";
import { useWorkspace } from "../api/queries";
import { type LocaleContextValue, localiseProblem, useLocale, useT } from "../i18n";
import { AppShell } from "../shell/AppShell";
import { Menu, MenuItem } from "../shell/Menu";
import { ProblemBanner } from "../shell/ProblemBanner";
import { ArchiveAgentDialog } from "./ArchiveAgent";
import { agentKeys, loadAgentDraft, saveAgentDraft, usePublishAgent } from "./api";
import { type AgentStore, AgentStoreContext, createAgentStore, type SaveState, useAgent } from "./store";

/**
 * One agent (ADR-079 §3): loads its draft once into the store that Build, Test and Runs share, so
 * autosave keeps running while the builder moves between them. Leaving the page saves first.
 */
export function AgentLayout({ workspaceId, botId }: { workspaceId: string; botId: string }) {
  const t = useT();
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
      <AppShell title={t("build.agent.title")} workspaceId={workspaceId} botId={botId} active="Build">
        <div className="flex flex-col gap-6 p-9" role="status" aria-busy="true" aria-label={t("build.agent.loading")}>
          <Skeleton className="h-6 w-12" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-full" />
        </div>
      </AppShell>
    );
  }
  if ("error" in state) {
    return (
      <AppShell title={t("build.agent.title")} workspaceId={workspaceId} botId={botId} active="Build">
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

/** The top bar's save line, from when the last save finished (ADR-089). */
function savedLine(savedAt: number | undefined, now: number, t: LocaleContextValue["t"]): string {
  if (savedAt === undefined) return t("build.save.saved");
  const minutes = Math.floor(Math.max(0, now - savedAt) / 60_000);
  if (minutes < 1) return t("build.save.justNow");
  if (minutes < 60) return t("build.save.minutesAgo", { count: minutes });
  return t("build.save.hoursAgo", { count: Math.floor(minutes / 60) });
}

function saveLabel(
  save: SaveState,
  savedAt: number | undefined,
  now: number,
  t: LocaleContextValue["t"],
  locale: string,
): { text: string; tone: "quiet" | "warning" | "error" } {
  if (save === "saved") return { text: savedLine(savedAt, now, t), tone: "quiet" };
  if (save === "pending" || save === "saving") return { text: t("build.save.saving"), tone: "quiet" };
  if (save === "invalid") return { text: t("build.save.invalid"), tone: "warning" };
  const error = save.error === null ? t("build.save.couldNotSave") : localiseProblem(save.error, locale).title;
  return { text: t("build.save.failed", { error }), tone: "error" };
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
  const { t, locale } = useLocale();
  const save = useAgent((s) => s.save);
  const savedAt = useAgent((s) => s.savedAt);
  const navigate = useNavigate();
  const now = useMinuteClock();
  const [publishing, setPublishing] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const name = useAgent((s) => s.spec.name);
  const live = useAgent((s) => s.publishedVersionId !== null);
  const canManage = useWorkspace(workspaceId).data?.permissions.includes("bot.delete") ?? false;
  const label = saveLabel(save, savedAt, now, t, locale);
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
        icon={<Play className="size-icon" />}
        onClick={() => (onTest ? onTest() : go("/w/$workspaceId/b/$botId/test"))}
      >
        {t("build.actions.test")}
      </Button>
      <Button
        variant="primary"
        icon={<Send className="wk-flip-rtl size-icon" />}
        onClick={() => setPublishing(true)}
        disabled={save === "invalid"}
      >
        {t("build.actions.publish")}
      </Button>
      <Menu
        label={t("build.actions.more")}
        align="end"
        triggerClassName="flex size-control items-center justify-center rounded-md text-secondary transition-colors hover:bg-subtle hover:text-primary"
        trigger={<EllipsisVertical className="size-icon-lg" aria-hidden="true" />}
      >
        {(close) => (
          <>
            <MenuItem
              icon={<Maximize2 />}
              onSelect={() => {
                close();
                go("/w/$workspaceId/b/$botId/test");
              }}
            >
              {t("build.actions.fullScreenTest")}
            </MenuItem>
            <MenuItem
              icon={<MessagesSquare />}
              onSelect={() => {
                close();
                go("/w/$workspaceId/b/$botId/runs");
              }}
            >
              {t("build.actions.conversations")}
            </MenuItem>
            <MenuItem
              icon={<PlugZap />}
              onSelect={() => {
                close();
                go("/w/$workspaceId/b/$botId/connections");
              }}
            >
              {t("build.actions.integrations")}
            </MenuItem>
            {canManage ? (
              <>
                <hr className="my-2 border-hairline" />
                <MenuItem
                  icon={<Trash2 />}
                  tone="danger"
                  onSelect={() => {
                    close();
                    setArchiving(true);
                  }}
                >
                  {t("build.actions.archive")}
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
  const t = useT();
  const publish = usePublishAgent(workspaceId, botId);
  const navigate = useNavigate();
  const flush = useAgent((s) => s.flush);
  const setPublished = useAgent((s) => s.setPublished);
  const qc = useQueryClient();
  const [label, setLabel] = useState("");
  const [notes, setNotes] = useState("");
  const [done, setDone] = useState<number | undefined>(undefined);
  // ADR-128 §E: write tools nobody confirms are a choice the builder makes here, not a default.
  const unconfirmed = unconfirmedWriteTools(useAgent((s) => s.spec));
  const [accepted, setAccepted] = useState(false);
  const blocked = unconfirmed.length > 0 && !accepted;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (blocked) return;
    await flush();
    const version = await publish.mutateAsync({
      label: label.trim() || t("build.publish.labelPlaceholder"),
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
      setAccepted(false);
      publish.reset();
    }
    onOpenChange(next);
  };

  return (
    <Dialog
      open={open}
      onOpenChange={close}
      title={done ? t("build.publish.doneTitle", { n: done }) : t("build.publish.title")}
      description={done ? t("build.publish.doneBody") : t("build.publish.body")}
      footer={
        done ? (
          <>
            <Button
              onClick={() => {
                close(false);
                void navigate({ to: "/w/$workspaceId/b/$botId/versions", params: { workspaceId, botId } });
              }}
            >
              {t("build.publish.viewHistory")}
            </Button>
            <Button variant="primary" onClick={() => close(false)}>
              {t("build.publish.done")}
            </Button>
          </>
        ) : (
          <>
            <Button onClick={() => close(false)}>{t("build.publish.cancel")}</Button>
            <Button
              variant="primary"
              type="submit"
              form="publish-agent"
              disabled={publish.isPending || blocked}
              icon={<WakeelkIcon name="arrow" className="size-icon" />}
            >
              {publish.isPending ? t("build.publish.publishing") : t("build.actions.publish")}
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
          {unconfirmed.length > 0 ? (
            <div className="flex flex-col gap-4">
              <Banner tone="warning" title={t("build.publish.unconfirmed.title")}>
                <p>{t("build.publish.unconfirmed.body")}</p>
                <ul className="mt-2 flex flex-wrap gap-2">
                  {unconfirmed.map((tool) => (
                    <li key={tool.name}>
                      <Badge>
                        <code dir="ltr" className="font-mono">
                          {tool.name}
                        </code>
                      </Badge>
                    </li>
                  ))}
                </ul>
              </Banner>
              <Checkbox label={t("build.publish.unconfirmed.accept")} checked={accepted} onChange={setAccepted} />
            </div>
          ) : null}
          <Field label={t("build.publish.label")} help={t("build.publish.labelHelp")}>
            {(c) => (
              <Input
                {...c}
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                maxLength={80}
                placeholder={t("build.publish.labelPlaceholder")}
                dir="auto"
              />
            )}
          </Field>
          <Field label={t("build.publish.notes")} help={t("build.publish.notesHelp")}>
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
  const t = useT();
  const conflict = useAgent((s) => s.conflict);
  const dismiss = useAgent((s) => s.dismissConflict);
  if (!conflict) return null;
  return (
    <div className="px-6 pt-6">
      <Banner tone="warning" title={t("build.conflict.title")}>
        <span className="flex items-center justify-between gap-6">
          {t("build.conflict.body")}
          <Button size="compact" onClick={dismiss}>
            {t("build.conflict.dismiss")}
          </Button>
        </span>
      </Banner>
    </div>
  );
}
