import { Link } from "@tanstack/react-router";
import { ADD_CARD, AddCardBody, DashboardPage, FloatingSwitcher } from "@wakeel/ui";
import { ArrowDownUp, Plus } from "lucide-react";
import { useMemo, useState } from "react";
import { useQuota, useWorkspace } from "../api/queries";
import { useLocale } from "../i18n";
import { AppShell } from "../shell/AppShell";
import { ProblemBanner } from "../shell/ProblemBanner";
import { ArchivedAgents } from "./ArchiveAgent";
import { useAgentActivity, useAgents, useArchivedAgents } from "./api";
import { AgentsShelf } from "./home/AgentsShelf";
import { HomeHeader } from "./home/HomeHeader";
import { Overview } from "./home/Overview";
import { useStoredChoice } from "./home/use-stored-choice";
import { SubscriptionNotice } from "./SubscriptionNotice";

/**
 * Workspace home (ADR-092 §6, after ADR-079 §3 and ADR-080): the workspace dashboard. A greeting,
 * this week's numbers (messages, errors, live agents) with the change from the week before, the
 * daily messages chart, the plan and its usage, every agent in a table, and recent activity. The
 * floating switcher turns the page into the agents as cards, or the archive (ADR-090). Every number
 * comes from the api; nothing is drawn that the api did not return.
 */

type Shelf = "overview" | "agents" | "archived";

const SHELVES = ["overview", "agents", "archived"] as const;

export function AgentsHome({ workspaceId }: { workspaceId: string }) {
  const { t, formatNumber } = useLocale();
  const workspace = useWorkspace(workspaceId);
  const agents = useAgents(workspaceId);
  const activity = useAgentActivity(workspaceId);
  const [shelf, setShelf] = useStoredChoice<Shelf>("wakeel-studio-home-shelf", SHELVES, "overview");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<"updated" | "name">("updated");
  const canCreate = workspace.data?.permissions.includes("bot.create") ?? false;
  const canManage = workspace.data?.permissions.includes("bot.delete") ?? false;
  const canInvite = workspace.data?.permissions.includes("member.invite") ?? false;
  const archivedCount = useArchivedAgents(workspaceId).data?.length ?? 0;
  // Shared with the plan cards below through the query cache: one request.
  const quota = useQuota(workspaceId);
  const error = workspace.error ?? agents.error;
  const loading = workspace.isPending || agents.isPending;
  const all = agents.data ?? [];
  const live = all.filter((a) => a.publishedVersionId !== null).length;
  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    const found = q
      ? (agents.data ?? []).filter((a) => `${a.name} ${a.summary}`.toLowerCase().includes(q))
      : [...(agents.data ?? [])];
    return found.sort((a, b) =>
      sort === "name" ? a.name.localeCompare(b.name) : Date.parse(b.updatedAt) - Date.parse(a.updatedAt),
    );
  }, [agents.data, query, sort]);
  const newAgent = (
    <Link to="/w/$workspaceId/new-agent" params={{ workspaceId }} className={ADD_CARD}>
      <AddCardBody icon={<Plus />} title={t("agentsHome.newAgent")} detail={t("agentsHome.newAgent.detail")} />
    </Link>
  );

  const searchAndSort = (
    <>
      <button
        type="button"
        onClick={() => setSort(sort === "updated" ? "name" : "updated")}
        className="wk-tool-button"
        title={t(sort === "updated" ? "agentsHome.sort.byEdited" : "agentsHome.sort.byName")}
      >
        <ArrowDownUp className="size-icon" />
        <span>{t(sort === "updated" ? "agentsHome.sort.edited" : "agentsHome.sort.name")}</span>
      </button>
    </>
  );

  return (
    <AppShell
      bar={false}
      workspaceId={workspaceId}
      active="Agents"
      dock={
        <FloatingSwitcher
          label={t("agentsHome.shelf.label")}
          title={t("agentsHome.shelf.title")}
          value={shelf}
          onChange={setShelf}
          options={[
            { value: "overview", label: t("agentsHome.shelf.overview") },
            { value: "agents", label: t("agentsHome.shelf.agents") },
            {
              value: "archived",
              label:
                archivedCount > 0
                  ? t("agentsHome.shelf.archivedCount", { count: formatNumber(archivedCount) })
                  : t("agentsHome.shelf.archived"),
            },
          ]}
        />
      }
    >
      <DashboardPage>
        <HomeHeader
          workspaceId={workspaceId}
          workspaceName={workspace.data?.name}
          loading={loading}
          agentCount={all.length}
          live={live}
          showSearch={shelf !== "archived"}
          query={query}
          onQuery={setQuery}
          canCreate={canCreate}
          canInvite={canInvite}
        />

        <SubscriptionNotice standing={quota.data?.standing} />

        {error ? (
          <ProblemBanner error={error} />
        ) : shelf === "archived" ? (
          <ArchivedAgents workspaceId={workspaceId} canManage={canManage} />
        ) : shelf === "agents" ? (
          <AgentsShelf
            workspaceId={workspaceId}
            all={all}
            list={list}
            activity={activity.data}
            loading={loading}
            query={query}
            canCreate={canCreate}
            canManage={canManage}
            sortButton={searchAndSort}
            newAgent={newAgent}
          />
        ) : (
          <Overview
            workspaceId={workspaceId}
            all={all}
            list={list}
            live={live}
            activity={activity}
            loading={loading}
            query={query}
            canCreate={canCreate}
            canManage={canManage}
            sortButton={searchAndSort}
            newAgent={newAgent}
          />
        )}
      </DashboardPage>
    </AppShell>
  );
}
