import { BRAND } from "@wakeel/config/brand";
import type {
  Channel,
  ChannelKind,
  ChannelSetup,
  IntegrationConnection,
  IntegrationProvider,
} from "@wakeel/contracts/browser";
import { Button, Card, EmptyState, Input, Select, Skeleton } from "@wakeel/ui";
import {
  Building2,
  CalendarDays,
  CreditCard,
  FolderOpen,
  Handshake,
  LifeBuoy,
  type LucideIcon,
  Megaphone,
  MessagesSquare,
  PlugZap,
  Search,
  ShoppingBag,
  Truck,
  Users,
  Workflow,
} from "lucide-react";
import { type CSSProperties, useRef, useState } from "react";
import { AppMark } from "../../agents/cards/AppMark";
import { useChannels } from "../../api/inbox";
import { useIntegrations } from "../../api/integrations";
import { useBots, useWorkspace } from "../../api/queries";
import { useLocale, useT } from "../../i18n";
import { useSettingsT } from "../../i18n/settings-copy";
import { Logo } from "../../shell/Logo";
import { ProblemBanner } from "../../shell/ProblemBanner";
import { ChannelMark } from "../inbox/ChannelMark";
import { CONNECTABLE_KINDS, KIND_LABEL } from "../inbox/model";
import { ConnectIntegrationDialog } from "../workspace/ConnectIntegrationDialog";
import { useIntegrationMessages, useIntegrationProviderCopy } from "../workspace/integration-provider-copy";
import { SetCard } from "../workspace/parts";
import { SettingsLayout } from "../workspace/SettingsLayout";
import { AppSheet } from "./AppSheet";
import { CreateChannelDialog, SetupDialog } from "./ChannelDialogs";
import { ChannelSheet } from "./ChannelSheet";
import { ConnectedTable } from "./ConnectedTable";
import { COMING, type Coming } from "./coming";
import { byUrgency, CATALOG, type CatalogEntry, CHANNEL_ABOUT, type Connected, type GroupId, matches } from "./model";

const GROUP_ICON: Record<GroupId, LucideIcon> = {
  channels: MessagesSquare,
  crm: Handshake,
  erp: Building2,
  store: ShoppingBag,
  payments: CreditCard,
  shipping: Truck,
  support: LifeBuoy,
  calendar: CalendarDays,
  files: FolderOpen,
  team: Users,
  marketing: Megaphone,
  automation: Workflow,
};

/** The two rows of logos on the panel, the ones most customers look for first. */
const WALL = [
  ["whatsapp", "odoo", "salesforce", "shopify", "sap", "google-sheets", "zendesk", "slack", "stripe"],
  ["zoho-crm", "instagram", "hubspot", "salla", "google-calendar", "messenger", "notion", "microsoft-teams", "jira"],
] as const;

const isSoon = (e: CatalogEntry) => e.type === "channel" && e.soon === true;
/** A card's place in the arrival; the ones past the first screen come together, not a second later. */
const order = (i: number) => ({ "--wk-order": Math.min(i, 8) }) as CSSProperties;

/**
 * Settings → Integrations (ADR-140): one page for everything the workspace connects. First what is
 * connected, with whatever needs a person at the top; then what can be connected; then, by what each
 * is for, what cannot be yet (ADR-143).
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
  const lang = useLocale().locale === "ar" ? "ar" : "en";
  const workspace = useWorkspace(workspaceId);
  const can = (permission: string) => workspace.data?.permissions.includes(permission) ?? false;
  const seesChannels = can("inbox.read");
  const seesApps = can("integration.read");
  const channels = useChannels(workspaceId, seesChannels);
  const apps = useIntegrations(workspaceId, seesApps);
  const bots = useBots(workspaceId);
  const [query, setQuery] = useState("");
  const [group, setGroup] = useState<GroupId | "all">("all");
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
  const groups = CATALOG.filter((g) => group === "all" || g.id === group).map((g) => {
    const title = t(`hub.group.${g.id}`);
    const entries = (g.entries as readonly CatalogEntry[]).filter((e) => {
      const { name, about } = nameOf(e);
      return mayConnect(e) && matches(query, name, about, title);
    });
    const later = (COMING[g.id] as readonly Coming[]).filter((c) =>
      matches(query, c.name, c.also, c.about[lang], title),
    );
    return {
      id: g.id,
      title,
      ready: entries.filter((e) => !isSoon(e)),
      soon: [
        ...entries.filter(isSoon).map((e) => ({ id: e.id, mark: <EntryMark entry={e} size="md" />, ...nameOf(e) })),
        ...later.map((c) => ({ id: c.id, mark: <Logo id={c.id} />, name: c.name, about: c.about[lang] })),
      ],
    };
  });
  const ready = groups.flatMap((g) => g.ready);
  const later = groups.filter((g) => g.soon.length > 0);
  const browsing = query === "" && group === "all";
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
          {browsing ? <Hero /> : null}
          {channels.isError ? <ProblemBanner error={channels.error} /> : null}
          {apps.isError ? <ProblemBanner error={apps.error} /> : null}
          {pending ? (
            <Card label={t("hub.connected")} busy>
              <Skeleton className="h-9 w-full" />
              <Skeleton className="h-9 w-full" />
              <Skeleton className="h-9 w-full" />
            </Card>
          ) : shown.length > 0 ? (
            <SetCard title={t("hub.connected")} about={t("hub.connected.about")} icon={<PlugZap />} flush>
              <ConnectedTable
                rows={shown}
                nameOf={(r) => nameOf(entryOf(r)).name}
                agentOf={(id) => bots.data?.find((b) => b.id === id)?.name}
                onOpen={(r) => setOpen({ type: r.type, id: r.item.id })}
              />
              {apps.hasNextPage ? (
                <div className="wk-set__foot justify-center">
                  <Button disabled={apps.isFetchingNextPage} onClick={() => void apps.fetchNextPage()}>
                    {tApp("integrations.loadMore")}
                  </Button>
                </div>
              ) : null}
            </SetCard>
          ) : null}

          <div className="wk-hub__tools">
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
            <Select
              aria-label={t("hub.filter")}
              value={group}
              onChange={(e) => setGroup(e.target.value as GroupId | "all")}
            >
              {(["all", ...CATALOG.map((g) => g.id)] as const).map((id) => (
                <option key={id} value={id}>
                  {t(`hub.group.${id}`)}
                </option>
              ))}
            </Select>
          </div>

          {ready.length > 0 ? (
            <section className="wk-hub__section" aria-labelledby="hub-ready">
              <div>
                <h2 id="hub-ready" className="wk-hub__title">
                  {t("hub.ready")}
                </h2>
                <p className="wk-hub__about">{t("hub.ready.about")}</p>
              </div>
              <div className="wk-hub__grid">
                {ready.map((e, i) => {
                  const { name, about } = nameOf(e);
                  const count = countOf(e);
                  return (
                    <article key={`${group}-${e.id}`} className="wk-app wk-build-in" style={order(i)} aria-label={name}>
                      <div className="wk-app__body">
                        <EntryMark entry={e} size="lg" />
                        <h3 className="wk-app__name">{name}</h3>
                        <p className="wk-app__about">{about}</p>
                      </div>
                      <div className="wk-app__foot">
                        {count > 0 ? (
                          <p className="wk-app__count">
                            <span className="wk-dot" data-tone="success" aria-hidden="true" />
                            {t("hub.connectedCount", { count })}
                          </p>
                        ) : (
                          <p>{t("hub.notConnected")}</p>
                        )}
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
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          ) : null}

          {later.length > 0 ? (
            <section className="wk-hub__section" aria-labelledby="hub-soon">
              <div>
                <h2 id="hub-soon" className="wk-hub__title">
                  {t("hub.soon")}
                </h2>
                <p className="wk-hub__about">
                  {t("hub.soon.about")} <a href={`mailto:${BRAND.contactEmail}`}>{BRAND.contactEmail}</a>
                </p>
              </div>
              {later.map((g) => {
                const Glyph = GROUP_ICON[g.id];
                return (
                  <section key={g.id} className="wk-hub__section" aria-labelledby={`hub-${g.id}`}>
                    <h3 id={`hub-${g.id}`} className="wk-hub__kind-title wk-draws">
                      <Glyph aria-hidden="true" />
                      {g.title}
                    </h3>
                    <ul className="wk-hub__grid wk-hub__grid--soon">
                      {g.soon.map((c, i) => (
                        <li key={`${group}-${c.id}`} className="wk-soon wk-build-in" style={order(i)}>
                          {c.mark}
                          <bdi className="wk-soon__name">{c.name}</bdi>
                          <span>{tAll("inbox.channels.soon")}</span>
                          <span className="wk-soon__about">{c.about}</span>
                        </li>
                      ))}
                    </ul>
                  </section>
                );
              })}
            </section>
          ) : null}

          {query !== "" && !pending && shown.length === 0 && ready.length === 0 && later.length === 0 ? (
            <div className="wk-dashboard-table">
              <EmptyState
                title={t("hub.noMatch.title")}
                detail={t("hub.noMatch.detail")}
                action={
                  <Button
                    onClick={() => {
                      setQuery("");
                      setGroup("all");
                    }}
                  >
                    {t("hub.clear")}
                  </Button>
                }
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

function EntryMark({ entry, size }: { entry: CatalogEntry; size: "md" | "lg" }) {
  return entry.type === "channel" ? (
    <ChannelMark kind={entry.id} size={size} />
  ) : (
    <AppMark provider={entry.id} size={size} />
  );
}

/** What the page is for, beside the logos it is about. The logos repeat what the lists below say. */
function Hero() {
  const t = useSettingsT();
  return (
    <section className="wk-hub__hero" aria-labelledby="hub-hero">
      <div className="wk-hub__pitch">
        <h2 id="hub-hero">{t("hub.hero.title")}</h2>
        <p>{t("hub.hero.detail")}</p>
      </div>
      <div className="wk-hub__stage" aria-hidden="true">
        <div className="wk-hub__wall">
          {WALL.map((row) => (
            <div key={row[0]} className="wk-hub__track">
              {["first", "second"].map((copy) => (
                <span key={copy}>
                  {row.map((id) => (
                    <Logo key={id} id={id} size="lg" />
                  ))}
                </span>
              ))}
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
