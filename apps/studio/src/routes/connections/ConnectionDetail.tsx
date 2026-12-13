import { Link } from "@tanstack/react-router";
import { Badge, Banner, Skeleton, tabClasses } from "@wakeel/ui";
import { useAgentCrumbs } from "../../agents/Breadcrumb";
import { useConnection } from "../../api/connections";
import { type MessageKey, useT } from "../../i18n";
import { AppShell } from "../../shell/AppShell";
import { Page, PageHeader } from "../../shell/PageHeader";
import { ProblemBanner } from "../../shell/ProblemBanner";
import { DeliveriesTab } from "./detail/DeliveriesTab";
import { SetupTab } from "./detail/SetupTab";
import { DisabledBanner, PauseButton } from "./detail/StatusControls";
import type { Ids } from "./detail/shared";
import { TestTab } from "./detail/TestTab";
import { connectionStatus } from "./model";

export type ConnectionTab = "setup" | "deliveries" | "test";

const TABS: { id: ConnectionTab; label: MessageKey; to: string }[] = [
  { id: "setup", label: "connections.tab.setup", to: "/w/$workspaceId/b/$botId/connections/$connectionId" },
  {
    id: "deliveries",
    label: "connections.tab.deliveries",
    to: "/w/$workspaceId/b/$botId/connections/$connectionId/deliveries",
  },
  { id: "test", label: "connections.tab.test", to: "/w/$workspaceId/b/$botId/connections/$connectionId/test" },
];

/**
 * One connection (design system §5.11, task 5.5): Setup, Deliveries and Test. Tabs are links, so
 * each has its own address, as in Settings.
 */
export function ConnectionDetail({ tab, ...ids }: Ids & { tab: ConnectionTab }) {
  const t = useT();
  const connection = useConnection(ids.workspaceId, ids.botId, ids.connectionId);
  const c = connection.data;
  const status = c ? connectionStatus(c) : undefined;

  const crumbs = useAgentCrumbs(ids.workspaceId, ids.botId);
  return (
    <AppShell bar={false} active="Connections" workspaceId={ids.workspaceId} botId={ids.botId}>
      <Page crumbs={crumbs}>
        <div className="flex flex-col gap-6">
          <Link
            to="/w/$workspaceId/b/$botId/connections"
            params={{ workspaceId: ids.workspaceId, botId: ids.botId }}
            className="text-body text-secondary hover:text-primary"
          >
            {t("connections.all")}
          </Link>
          <PageHeader
            title={
              c ? (
                <span className="flex items-center gap-4">
                  <span dir="auto">{c.name}</span>
                  {status ? <Badge tone={status.tone}>{t(status.label)}</Badge> : null}
                </span>
              ) : connection.isError ? (
                t("connections.detail.fallbackTitle")
              ) : (
                <Skeleton className="h-5 w-12" />
              )
            }
            description={
              c
                ? t(c.target === "draft" ? "connections.detail.runs.draft" : "connections.detail.runs.production")
                : undefined
            }
            actions={c ? <PauseButton {...ids} connection={c} /> : null}
          />
          {c?.status === "disabled" ? <DisabledBanner {...ids} connection={c} /> : null}
          {c?.status === "paused" ? (
            <Banner title={t("connections.paused.title")}>{t("connections.paused.body")}</Banner>
          ) : null}
          <nav aria-label={t("connections.detail.nav")} className="flex gap-7 border-b border-hairline">
            {TABS.map((item) => (
              <Link
                key={item.id}
                to={item.to}
                params={ids}
                aria-current={item.id === tab ? "page" : undefined}
                className={tabClasses(item.id === tab)}
              >
                {t(item.label)}
              </Link>
            ))}
          </nav>
        </div>
        {connection.isError ? (
          <div>
            <ProblemBanner error={connection.error} />
          </div>
        ) : !c ? (
          <LoadingSections />
        ) : tab === "setup" ? (
          <SetupTab {...ids} connection={c} />
        ) : tab === "deliveries" ? (
          <DeliveriesTab {...ids} />
        ) : (
          <TestTab {...ids} connection={c} />
        )}
      </Page>
    </AppShell>
  );
}

function LoadingSections() {
  return (
    <div className="flex flex-col gap-6" aria-hidden="true">
      {[0, 1, 2].map((i) => (
        <Skeleton key={i} className="h-11 w-full" />
      ))}
    </div>
  );
}
