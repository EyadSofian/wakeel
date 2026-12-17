import {
  Card,
  EmptyState,
  FloatingSwitcher,
  SEGMENT_ITEM,
  SegmentedActions,
  Skeleton,
  StatCard,
  WidgetGrid,
} from "@wakeel/ui";
import { CalendarClock, CheckCheck, CircleAlert, ListChecks, Plus } from "lucide-react";
import { useState } from "react";
import { useTaskSummary, useTasks } from "../../api/crm";
import { useLocale, useT } from "../../i18n";
import { AppShell } from "../../shell/AppShell";
import { Page, PageHeader } from "../../shell/PageHeader";
import { ProblemBanner } from "../../shell/ProblemBanner";
import { CreateTaskDialog } from "./CreateTaskDialog";
import { TaskRow } from "./TaskList";

type View = "mine" | "today" | "overdue" | "done" | "team";

/** Tasks (ADR-115 §3): what is mine, what is due today, what is late, and what the team has. */
export function TasksScreen({ workspaceId }: { workspaceId: string }) {
  const t = useT();
  const { locale } = useLocale();
  const [view, setView] = useState<View>("mine");
  const [creating, setCreating] = useState(false);
  const summary = useTaskSummary(workspaceId);
  const tasks = useTasks(workspaceId, {
    scope: view === "team" ? "team" : "mine",
    ...(view === "today" ? { due: "today" } : view === "overdue" ? { due: "overdue" } : {}),
    ...(view === "done" ? { includeDone: true } : {}),
  });
  const s = summary.data;
  const rows = (tasks.data ?? []).filter((x) => (view === "done" ? x.status === "done" : true));
  return (
    <AppShell bar={false} workspaceId={workspaceId}>
      <Page>
        <PageHeader
          title={t("crm.tasks.title")}
          description={t("crm.tasks.description")}
          actions={
            <SegmentedActions label={t("crm.tasks.actions")}>
              <button type="button" className={SEGMENT_ITEM} data-primary="" onClick={() => setCreating(true)}>
                <Plus />
                {t("crm.task.new")}
              </button>
            </SegmentedActions>
          }
        />
        <WidgetGrid>
          <StatCard
            icon={<ListChecks />}
            tone="ink"
            loading={!s}
            locale={locale}
            value={s?.open ?? 0}
            caption={t("crm.tasks.view.mine")}
          />
          <StatCard
            icon={<CalendarClock />}
            tone="neutral"
            loading={!s}
            locale={locale}
            value={s?.dueToday ?? 0}
            caption={t("crm.tasks.view.today")}
          />
          <StatCard
            icon={<CircleAlert />}
            tone="highlight"
            loading={!s}
            locale={locale}
            value={s?.overdue ?? 0}
            caption={t("crm.tasks.view.overdue")}
          />
          <StatCard
            icon={<CheckCheck />}
            tone="accent"
            loading={!s}
            locale={locale}
            value={s?.doneLast7Days ?? 0}
            caption={t("crm.tasks.doneWeek")}
          />
        </WidgetGrid>
        {tasks.isError ? (
          <ProblemBanner error={tasks.error} />
        ) : tasks.isPending ? (
          <Card label={t("crm.tasks.title")} busy>
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-9 w-full" />
          </Card>
        ) : rows.length === 0 ? (
          <Card label={t("crm.tasks.title")}>
            <EmptyState title={t(`crm.tasks.empty.${view}`)} detail={t("crm.tasks.empty.detail")} />
          </Card>
        ) : (
          <Card flush label={t("crm.tasks.title")}>
            {rows.map((task) => (
              <TaskRow key={task.id} workspaceId={workspaceId} task={task} />
            ))}
          </Card>
        )}
        <FloatingSwitcher
          label={t("crm.tasks.views")}
          title={t("crm.deals.view")}
          value={view}
          onChange={setView}
          options={[
            { value: "mine", label: t("crm.tasks.view.mine") },
            { value: "today", label: t("crm.tasks.view.today") },
            { value: "overdue", label: t("crm.tasks.view.overdue") },
            { value: "done", label: t("crm.tasks.view.done") },
            { value: "team", label: t("crm.tasks.view.team") },
          ]}
        />
      </Page>
      <CreateTaskDialog workspaceId={workspaceId} open={creating} onClose={() => setCreating(false)} />
    </AppShell>
  );
}
