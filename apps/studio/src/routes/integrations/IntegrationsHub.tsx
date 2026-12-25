import type {
  Channel,
  ChannelKind,
  ChannelSetup,
  IntegrationConnection,
  IntegrationProvider,
} from "@wakeel/contracts/browser";
import { Badge, Button, Card, EmptyState, Input, Skeleton } from "@wakeel/ui";
import { Search } from "lucide-react";
import { useRef, useState } from "react";
import { AppMark } from "../../agents/cards/AppMark";
import { useChannels } from "../../api/inbox";
import { useIntegrations } from "../../api/integrations";
import { useBots, useWorkspace } from "../../api/queries";
import { useT } from "../../i18n";
import { useSettingsT } from "../../i18n/settings-copy";
import { ProblemBanner } from "../../shell/ProblemBanner";
import { ChannelMark } from "../inbox/ChannelMark";
import { CONNECTABLE_KINDS, KIND_LABEL } from "../inbox/model";
import { ConnectIntegrationDialog } from "../workspace/ConnectIntegrationDialog";
import { useIntegrationMessages, useIntegrationProviderCopy } from "../workspace/integration-provider-copy";
import { SettingsLayout } from "../workspace/SettingsLayout";
import { AppSheet } from "./AppSheet";
import { CreateChannelDialog, SetupDialog } from "./ChannelDialogs";
import { ChannelSheet } from "./ChannelSheet";
import { ConnectedTable } from "./ConnectedTable";
import { byUrgency, CATALOG, type CatalogEntry, CHANNEL_ABOUT, type Connected, matches } from "./model";

/**
 * Settings → Integrations (ADR-140): one page for everything the workspace connects. First what is
 * connected, with whatever needs a person at the top; then the catalogue, by what each thing is for.
 */
export function IntegrationsHub({
  workspaceId,
  connect,
  agent,
}: {
  workspaceId: string;
  /** Opens the connect dialog for this channel at once (a link from an agent's Integrations page). */
  connect?: ChannelKind | undefined;
  agent?: string | undefined;
}) {
  const t = useSettingsT();
  const tAll = useT();
  const tApp = useIntegrationMessages();
  const nameOf = useEntryNames();
  const workspace = useWorkspace(workspaceId);
  const can = (permission: string) => workspace.data?.permissions.includes(permission) ?? false;
  const seesChannels = can("inbox.read");
  const seesApps = can("integration.read");
  const channels = useChannels(workspaceId, seesChannels);
  const apps = useIntegrations(workspaceId, seesApps);
  const bots = useBots(workspaceId);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<{ type: Connected["type"]; id: string }>();
  const [creating, setCreating] = useState<ChannelKind | undefined>(
    connect && CONNECTABLE_KINDS.includes(connect) ? connect : undefined,
  );
  const [setup, setSetup] = useState<{ channel: Channel; setup: ChannelSetup }>();
  const [dialog, setDialog] = useState<{
    instance: number;
    open: boolean;
    provider: IntegrationProvider;
    replacing: IntegrationConnection | undefined;
  }>();
  const connectButton = useRef<HTMLButtonElement | null>(null);
  const connectApp = (provider: IntegrationProvider, replacing?: IntegrationConnection) =>
    setDialog((d) => ({ instance: (d?.instance ?? 0) + 1, open: true, provider, replacing }));

  const channelRows = channels.data ?? [];
  const appRows = apps.data?.pages.flatMap((p) => p.data) ?? [];
  const rows = byUrgency([
    ...channelRows.map((item) => ({ type: "channel" as const, item })),
    ...appRows.map((item) => ({ type: "app" as const, item })),
  ]);
  const shown = rows.filter((r) => matches(query, r.item.name, nameOf(entryOf(r)).name));
  const pending =
    workspace.isPending || (seesChannels && channels.isPending) || (seesApps && apps.isPending && !apps.isError);
  const mayConnect = (e: CatalogEntry) => can(e.type === "channel" ? "inbox.manage_channels" : "integration.manage");
  const groups = CATALOG.map((g) => ({
    id: g.id,
    entries: (g.entries as readonly CatalogEntry[]).filter((e) => {
      const { name, about } = nameOf(e);
      return mayConnect(e) && matches(query, name, about, t(`hub.group.${g.id}`));
    }),
  })).filter((g) => g.entries.length > 0);
  const countOf = (e: CatalogEntry) => rows.filter((r) => r.type === e.type && entryOf(r).id === e.id).length;
  const openChannel = open?.type === "channel" ? channelRows.find((c) => c.id === open.id) : undefined;
  const openApp = open?.type === "app" ? appRows.find((c) => c.id === open.id) : undefined;

  return (
    <SettingsLayout workspaceId={workspaceId} tab="integrations">
      {workspace.isError ? (
        <ProblemBanner error={workspace.error} />
      ) : workspace.data && !seesChannels && !seesApps ? (
        <EmptyState title={tApp("integrations.forbidden.title")} detail={tApp("integrations.forbidden.detail")} />
      ) : (
        <div className="wk-hub">
          <div className="wk-hub__search">
            <Search aria-hidden="true" />
            <Input
              type="search"
              dir="auto"
              aria-label={t("hub.search")}
              placeholder={t("hub.search")}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>

          {channels.isError ? <ProblemBanner error={channels.error} /> : null}
          {apps.isError ? <ProblemBanner error={apps.error} /> : null}
          {pending ? (
            <Card label={t("hub.connected")} busy>
              <Skeleton className="h-9 w-full" />
              <Skeleton className="h-9 w-full" />
              <Skeleton className="h-9 w-full" />
            </Card>
          ) : shown.length > 0 ? (
            <section className="wk-hub__section" aria-labelledby="hub-connected">
              <h2 id="hub-connected" className="wk-hub__title">
                {t("hub.connected")}
              </h2>
              <div className="wk-dashboard-table">
                <ConnectedTable
                  rows={shown}
                  nameOf={(r) => nameOf(entryOf(r)).name}
                  agentOf={(id) => bots.data?.find((b) => b.id === id)?.name}
                  onOpen={(r) => setOpen({ type: r.type, id: r.item.id })}
                />
              </div>
              {apps.hasNextPage ? (
                <div>
                  <Button disabled={apps.isFetchingNextPage} onClick={() => void apps.fetchNextPage()}>
                    {tApp("integrations.loadMore")}
                  </Button>
                </div>
              ) : null}
            </section>
          ) : query === "" && !channels.isError && !apps.isError ? (
            <div className="wk-dashboard-table">
              <EmptyState title={t("hub.empty.title")} detail={t("hub.empty.detail")} />
            </div>
          ) : null}

          {groups.map((g) => (
            <section key={g.id} className="wk-hub__section" aria-labelledby={`hub-${g.id}`}>
              <div>
                <h2 id={`hub-${g.id}`} className="wk-hub__title">
                  {t(`hub.group.${g.id}`)}
                </h2>
                <p className="wk-hub__about">{t(`hub.group.${g.id}.about`)}</p>
              </div>
              <div className="wk-hub__grid">
                {g.entries.map((e) => {
                  const { name, about } = nameOf(e);
                  const count = countOf(e);
                  const soon = e.type === "channel" && e.soon;
                  return (
                    <article key={e.id} className="wk-app" aria-label={name}>
                      <div className="wk-app__head">
                        <EntryMark entry={e} />
                        {soon ? (
                          <Badge>{tAll("inbox.channels.soon")}</Badge>
                        ) : (
                          <Button
                            size="compact"
                            onClick={(event) => {
                              connectButton.current = event.currentTarget;
                              if (e.type === "channel") setCreating(e.id);
                              else connectApp(e.id);
                            }}
                          >
                            {t("hub.connect")}
                          </Button>
                        )}
                      </div>
                      <h3 className="wk-app__name">{name}</h3>
                      <p className="wk-app__about">{about}</p>
                      {count > 0 ? (
                        <p className="wk-app__count">
                          <span className="wk-dot" data-tone="success" aria-hidden="true" />
                          {t("hub.connectedCount", { count })}
                        </p>
                      ) : null}
                    </article>
                  );
                })}
              </div>
            </section>
          ))}

          {query !== "" && !pending && shown.length === 0 && groups.length === 0 ? (
            <div className="wk-dashboard-table">
              <EmptyState
                title={t("hub.noMatch.title")}
                detail={t("hub.noMatch.detail")}
                action={<Button onClick={() => setQuery("")}>{t("hub.clear")}</Button>}
              />
            </div>
          ) : null}
        </div>
      )}

      <ChannelSheet
        workspaceId={workspaceId}
        channel={openChannel}
        agent={bots.data?.find((b) => b.id === openChannel?.botId)?.name}
        manage={can("inbox.manage_channels")}
        onSetup={(s) => openChannel && setSetup({ channel: openChannel, setup: s })}
        onClose={() => setOpen(undefined)}
      />
      <AppSheet
        workspaceId={workspaceId}
        connection={openApp}
        manage={can("integration.manage")}
        onReplace={(c) => connectApp(c.provider, c)}
        onClose={() => setOpen(undefined)}
      />
      {creating ? (
        <CreateChannelDialog
          workspaceId={workspaceId}
          kind={creating}
          agent={agent}
          onClose={() => setCreating(undefined)}
          onCreated={(channel, s) => {
            setCreating(undefined);
            setSetup({ channel, setup: s });
          }}
        />
      ) : null}
      {setup ? <SetupDialog channel={setup.channel} setup={setup.setup} onClose={() => setSetup(undefined)} /> : null}
      {dialog ? (
        <ConnectIntegrationDialog
          key={dialog.instance}
          open={dialog.open}
          provider={dialog.provider}
          workspaceId={workspaceId}
          replacing={dialog.replacing}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            connectButton.current?.focus();
          }}
          onClose={() => setDialog({ ...dialog, open: false })}
        />
      ) : null}
    </SettingsLayout>
  );
}

const entryOf = (r: Connected): CatalogEntry =>
  r.type === "channel" ? { type: "channel", id: r.item.kind } : { type: "app", id: r.item.provider };

/** What an entry is called and what it does, in the page's language. */
function useEntryNames(): (e: CatalogEntry) => { name: string; about: string } {
  const t = useT();
  const { provider } = useIntegrationProviderCopy();
  return (e) => {
    if (e.type === "channel") return { name: t(KIND_LABEL[e.id]), about: t(CHANNEL_ABOUT[e.id]) };
    const { name, description } = provider(e.id);
    return { name, about: description };
  };
}

function EntryMark({ entry }: { entry: CatalogEntry }) {
  return entry.type === "channel" ? (
    <ChannelMark kind={entry.id} size="lg" />
  ) : (
    <AppMark provider={entry.id} size="lg" />
  );
}
