// The agents shelf: every agent as cards or as a table, with sort and the remembered view.
import type { AgentActivity } from "@wakeel/contracts/browser";
import { Card, stagger } from "@wakeel/ui";
import { LayoutGrid, List } from "lucide-react";
import type { ReactNode } from "react";
import { useT } from "../../i18n";
import type { AgentListItem } from "../api";
import { AgentCard, CardSkeleton } from "./AgentCard";
import { AgentsTable, TableSkeleton } from "./AgentsTable";
import { useStoredChoice } from "./use-stored-choice";

export function AgentsShelf({
  workspaceId,
  all,
  list,
  activity,
  loading,
  query,
  canCreate,
  canManage,
  sortButton,
  newAgent,
}: {
  workspaceId: string;
  /** Every agent, before the search. */
  all: AgentListItem[];
  /** The agents that match the search, sorted. */
  list: AgentListItem[];
  activity: AgentActivity | undefined;
  loading: boolean;
  query: string;
  canCreate: boolean;
  canManage: boolean;
  sortButton: ReactNode;
  newAgent: ReactNode;
}) {
  const t = useT();
  const [view, setView] = useStoredChoice("wakeel-studio-home-view", ["grid", "list"] as const, "grid");
  return (
    <section aria-label={t("agentsHome.shelf.agents")} className="flex flex-col gap-6">
      <div className="flex items-center justify-end gap-4">
        {sortButton}
        <fieldset className="wk-segmented" aria-label={t("agentsHome.view")}>
          <button
            type="button"
            aria-pressed={view === "grid"}
            aria-label={t("agentsHome.view.cards")}
            title={t("agentsHome.view.cards")}
            onClick={() => setView("grid")}
          >
            <LayoutGrid className="size-icon-lg" />
          </button>
          <button
            type="button"
            aria-pressed={view === "list"}
            aria-label={t("agentsHome.view.list")}
            title={t("agentsHome.view.list")}
            onClick={() => setView("list")}
          >
            <List className="size-icon-lg" />
          </button>
        </fieldset>
      </div>
      {!loading && list.length === 0 && all.length > 0 ? (
        <p dir="auto" className="py-9 text-center text-body text-tertiary">
          {t("agentsHome.noMatch", { query })}
        </p>
      ) : view === "grid" ? (
        <div className="wk-agent-grid">
          {loading
            ? [0, 1].map((i) => <CardSkeleton key={i} />)
            : list.map((a, i) => (
                <AgentCard
                  key={a.botId}
                  agent={a}
                  workspaceId={workspaceId}
                  activity={activity}
                  order={Math.min(i, stagger.build.maxItems - 1)}
                  canManage={canManage}
                />
              ))}
          {canCreate && !loading ? newAgent : null}
        </div>
      ) : (
        <Card flush label={t("agentsHome.table.label")}>
          {loading ? (
            <TableSkeleton />
          ) : (
            <AgentsTable list={list} workspaceId={workspaceId} activity={activity} canManage={canManage} />
          )}
        </Card>
      )}
    </section>
  );
}
