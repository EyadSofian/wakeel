import { useNavigate } from "@tanstack/react-router";
import type { WebChatWidgetView } from "@wakeel/contracts/browser";
import { Banner, Button, EmptyState, Field, Select, Skeleton, tabClasses } from "@wakeel/ui";
import { ApiError, fieldErrors } from "@wakeel/web/api";
import { MessageSquareText } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useStore } from "zustand";
import { AgentActions } from "../../agents/AgentLayout";
import { useAgentCrumbs } from "../../agents/Breadcrumb";
import { useChannels, useCreateChannel } from "../../api/inbox";
import { useWorkspace } from "../../api/queries";
import { AppShell } from "../../shell/AppShell";
import { Page, PageHeader } from "../../shell/PageHeader";
import { ProblemBanner } from "../../shell/ProblemBanner";
import { useDraftPopups, useSaveWidget, useWidget } from "./api";
import { type WebChatKey as MessageKey, useWebChatT as useT } from "./copy";
import { DraftReview } from "./DraftReview";
import { InstallTab } from "./InstallTab";
import { LookTab } from "./LookTab";
import { cleanWidget, previewSettings, type WidgetDraft } from "./model";
import { PopupsTab } from "./PopupsTab";
import { Preview, type PreviewPage } from "./Preview";
import { createWidgetStore } from "./store";

type Tab = "look" | "popups" | "install";
const TABS: { id: Tab; label: MessageKey }[] = [
  { id: "look", label: "webChat.tab.look" },
  { id: "popups", label: "webChat.tab.popups" },
  { id: "install", label: "webChat.tab.install" },
];

/**
 * Agent → Web chat (ADR-124 §3): how the agent's website chat looks, what its popups say and where
 * they show, and how a site installs it, with the real widget previewed beside the form. An agent
 * with no web chat yet gets one with a click; one with several picks which to edit.
 */
export function WebChatScreen({
  workspaceId,
  botId,
  channelId,
}: {
  workspaceId: string;
  botId: string;
  channelId?: string | undefined;
}) {
  const t = useT();
  const navigate = useNavigate();
  const crumbs = useAgentCrumbs(workspaceId, botId);
  const workspace = useWorkspace(workspaceId);
  const channels = useChannels(workspaceId);
  const create = useCreateChannel(workspaceId);
  const manage = workspace.data?.permissions.includes("inbox.manage_channels") ?? false;
  const mine = (channels.data ?? []).filter((c) => c.kind === "web_chat" && c.botId === botId);
  const current = mine.find((c) => c.id === channelId) ?? mine[0];
  const pick = (id: string) =>
    void navigate({
      to: "/w/$workspaceId/b/$botId/web-chat",
      params: { workspaceId, botId },
      search: { channel: id },
    });

  let body: React.ReactNode;
  if (workspace.isPending || channels.isPending) body = <Loading />;
  else if (channels.error) body = <ProblemBanner error={channels.error} />;
  else if (!manage) body = <Banner tone="info" title={t("webChat.readOnly")} />;
  else if (!current)
    body = (
      <>
        <ProblemBanner error={create.error} />
        <EmptyState
          title={t("webChat.empty.title")}
          detail={t("webChat.empty.detail")}
          action={
            <Button
              variant="primary"
              icon={<MessageSquareText className="size-icon" strokeWidth={1.5} aria-hidden="true" />}
              disabled={create.isPending}
              onClick={() =>
                create.mutate(
                  { kind: "web_chat", name: t("webChat.defaultName"), botId, settings: {}, secrets: {} },
                  { onSuccess: (made) => pick(made.channel.id) },
                )
              }
            >
              {t("webChat.empty.add")}
            </Button>
          }
        />
      </>
    );
  else
    body = (
      <>
        {mine.length > 1 ? (
          <div className="wk-webchat__picker">
            <Field label={t("webChat.picker")}>
              {(c) => (
                <Select {...c} value={current.id} onChange={(e) => pick(e.target.value)}>
                  {mine.map((ch) => (
                    <option key={ch.id} value={ch.id}>
                      {ch.name}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          </div>
        ) : null}
        <Editor key={current.id} workspaceId={workspaceId} channelId={current.id} />
      </>
    );

  return (
    <AppShell bar={false} workspaceId={workspaceId} botId={botId}>
      <Page crumbs={crumbs}>
        <PageHeader
          title={t("webChat.title")}
          description={t("webChat.description")}
          actions={<AgentActions workspaceId={workspaceId} botId={botId} />}
        />
        {body}
      </Page>
    </AppShell>
  );
}

function Loading() {
  const t = useT();
  return (
    <div className="wk-webchat" role="status" aria-busy="true" aria-label={t("webChat.loading")}>
      <div className="flex flex-col gap-6">
        <Skeleton className="h-6 w-12" />
        <Skeleton className="h-control w-full" />
        <Skeleton className="h-control w-full" />
        <Skeleton className="h-control w-full" />
      </div>
      <Skeleton className="wk-webchat__frame" />
    </div>
  );
}

function Editor({ workspaceId, channelId }: { workspaceId: string; channelId: string }) {
  const view = useWidget(workspaceId, channelId);
  if (view.isPending) return <Loading />;
  if (view.error) return <ProblemBanner error={view.error} />;
  return <LoadedEditor workspaceId={workspaceId} view={view.data} reload={async () => (await view.refetch()).data} />;
}

function LoadedEditor({
  workspaceId,
  view,
  reload,
}: {
  workspaceId: string;
  view: WebChatWidgetView;
  reload: () => Promise<WebChatWidgetView | undefined>;
}) {
  const t = useT();
  const [store] = useState(() => createWidgetStore(view.settings as WidgetDraft));
  const [etag, setEtag] = useState(view.etag);
  const [tab, setTab] = useState<Tab>("look");
  const [page, setPage] = useState<PreviewPage>({ address: "/", title: "", signedIn: false });
  const [show, setShow] = useState<"popup" | "chat">("popup");
  const save = useSaveWidget(workspaceId, view.channelId);
  const draftAi = useDraftPopups(workspaceId, view.channelId);
  const [drafted, setDrafted] = useState<Parameters<typeof DraftReview>[0]["result"]>();
  const draft = useStore(store, (s) => s.draft);
  const dirty = useStore(store, (s) => s.dirty);
  const selected = useStore(store, (s) => s.selected);
  const settings = useMemo(() => previewSettings(draft), [draft]);
  const errors = useMemo(() => fieldErrors(save.error), [save.error]);
  const conflict = save.error instanceof ApiError && save.error.code === "revision_conflict";
  const previewUrl = `${new URL(view.scriptUrl).origin}/chat/v1/preview.html`;

  // The popup open in the editor, as its place among the popups the widget accepts.
  const pin = useMemo(() => {
    if (selected === undefined) return undefined;
    const target = draft.popups?.[selected];
    return target ? settings.popups.findIndex((p) => p.text === target.text.trim()) : undefined;
  }, [selected, draft.popups, settings.popups]);

  useEffect(() => {
    if (!dirty) return;
    const guard = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", guard);
    return () => window.removeEventListener("beforeunload", guard);
  }, [dirty]);

  const onSave = () =>
    save.mutate(
      { etag, widget: cleanWidget(draft) },
      {
        onSuccess: (saved) => {
          store.getState().reset(saved.settings as WidgetDraft);
          setEtag(saved.etag);
        },
      },
    );
  const loadSaved = async () => {
    const fresh = await reload();
    if (!fresh) return;
    store.getState().reset(fresh.settings as WidgetDraft);
    setEtag(fresh.etag);
    save.reset();
  };
  const keepMine = async () => {
    const fresh = await reload();
    if (!fresh) return;
    setEtag(fresh.etag);
    save.reset();
  };

  return (
    <div className="wk-webchat">
      <div className="flex min-w-0 flex-col gap-7">
        <div className="wk-webchat__bar">
          <div role="tablist" aria-label={t("webChat.tabs")} className="flex gap-6">
            {TABS.map((x) => (
              <button
                key={x.id}
                type="button"
                role="tab"
                id={`webchat-tab-${x.id}`}
                aria-selected={tab === x.id}
                aria-controls="webchat-panel"
                className={tabClasses(tab === x.id)}
                onClick={() => setTab(x.id)}
              >
                {t(x.label)}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-5">
            <span className="text-small text-secondary" aria-live="polite">
              {save.isPending ? t("webChat.saving") : dirty ? t("webChat.unsaved") : t("webChat.saved")}
            </span>
            <Button variant="primary" disabled={!dirty || save.isPending} onClick={onSave}>
              {t("webChat.save")}
            </Button>
          </div>
        </div>

        {conflict ? (
          <Banner tone="warning" title={t("webChat.conflict.title")}>
            <span className="flex flex-wrap gap-4">
              <Button size="compact" onClick={() => void loadSaved()}>
                {t("webChat.conflict.load")}
              </Button>
              <Button size="compact" onClick={() => void keepMine()}>
                {t("webChat.conflict.keep")}
              </Button>
            </span>
          </Banner>
        ) : (
          <ProblemBanner error={save.error} />
        )}

        <div id="webchat-panel" role="tabpanel" aria-labelledby={`webchat-tab-${tab}`}>
          {tab === "look" ? <LookTab store={store} errors={errors} /> : null}
          {tab === "popups" ? (
            <>
              <ProblemBanner error={draftAi.error} />
              <PopupsTab
                store={store}
                errors={errors}
                drafting={draftAi.isPending}
                onDraft={() => draftAi.mutate({}, { onSuccess: setDrafted })}
              />
            </>
          ) : null}
          {tab === "install" ? <InstallTab workspaceId={workspaceId} view={view} /> : null}
        </div>
      </div>

      <Preview
        previewUrl={previewUrl}
        settings={settings}
        page={page}
        onPage={setPage}
        show={show}
        onShow={setShow}
        pin={pin !== undefined && pin >= 0 ? pin : undefined}
      />

      <DraftReview
        result={drafted}
        onClose={() => setDrafted(undefined)}
        onAdd={(popups) => {
          store.getState().addPopups(popups);
          setDrafted(undefined);
          setShow("popup");
        }}
        onReplace={(popups) => {
          store.getState().replacePopups(popups);
          setDrafted(undefined);
          setShow("popup");
        }}
      />
    </div>
  );
}
