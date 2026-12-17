import { Button, EmptyState, Skeleton } from "@wakeel/ui";
import { Plus } from "lucide-react";
import { useState } from "react";
import { useTaskSummary, useTasks } from "../../api/crm";
import { useT } from "../../i18n";
import { AppShell } from "../../shell/AppShell";
import { Page, PageHeader } from "../../shell/PageHeader";
import { ProblemBanner } from "../../shell/ProblemBanner";
import { CreateTaskDialog } from "./CreateTaskDialog";
import { TaskRow } from "./TaskList";

type View = "mine" | "today" | "overdue" | "done" | "team";

/** Tasks (ADR-115 §3): what is mine, what is due today, what is late, and what the team has. */
export function TasksScreen({ workspaceId }: { workspaceId: string }) {
  const t = useT();
  const [view, setView] = useState<View>("mine");
  const [creating, setCreating] = useState(false);
  const summary = useTaskSummary(workspaceId);
  const tasks = useTasks(workspaceId, {
    scope: view === "team" ? "team" : "mine",
    ...(view === "today" ? { due: "today" } : view === "overdue" ? { due: "overdue" } : {}),
    ...(view === "done" ? { includeDone: true } : {}),
  });
  const s = summary.data;
  const chips: { id: View; label: string; n?: number | undefined }[] = [
    { id: "mine", label: t("crm.tasks.view.mine"), n: s?.open },
    { id: "today", label: t("crm.tasks.view.today"), n: s?.dueToday },
    { id: "overdue", label: t("crm.tasks.view.overdue"), n: s?.overdue },
    { id: "done", label: t("crm.tasks.view.done"), n: s?.doneLast7Days },
    { id: "team", label: t("crm.tasks.view.team") },
  ];
  const rows = (tasks.data ?? []).filter((x) => (view === "done" ? x.status === "done" : true));
  return (
    <AppShell bar={false} workspaceId={workspaceId}>
      <Page>
        <PageHeader
          title={t("crm.tasks.title")}
          description={t("crm.tasks.description")}
          actions={
            <Button
              variant="primary"
              icon={<Plus className="size-icon" aria-hidden="true" />}
              onClick={() => setCreating(true)}
            >
              {t("crm.task.new")}
            </Button>
          }
        />
        <fieldset className="m-0 flex flex-wrap gap-2 border-0 p-0" aria-label={t("crm.tasks.views")}>
          {chips.map((c) => (
            <button
              key={c.id}
              type="button"
              aria-pressed={view === c.id}
              className={`rounded-full border border-hairline px-3 py-1 text-small ${view === c.id ? "bg-accent-subtle text-accent-text" : "bg-surface text-secondary"}`}
              onClick={() => setView(c.id)}
            >
              {c.label}
              {c.n ? ` ${c.n}` : ""}
            </button>
          ))}
        </fieldset>
        {tasks.isError ? (
          <ProblemBanner error={tasks.error} />
        ) : tasks.isPending ? (
          <div className="flex flex-col gap-2" aria-hidden="true">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-6 w-full" />
            ))}
          </div>
        ) : rows.length === 0 ? (
          <div className="wk-dashboard-table">
            <EmptyState title={t(`crm.tasks.empty.${view}`)} detail={t("crm.tasks.empty.detail")} />
          </div>
        ) : (
          <div className="flex flex-col divide-y divide-hairline rounded-lg border border-hairline bg-surface">
            {rows.map((task) => (
              <TaskRow key={task.id} workspaceId={workspaceId} task={task} />
            ))}
          </div>
        )}
      </Page>
      <CreateTaskDialog workspaceId={workspaceId} open={creating} onClose={() => setCreating(false)} />
    </AppShell>
  );
}
