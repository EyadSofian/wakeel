import type { Task } from "@wakeel/contracts/browser";
import { Badge, Button, Card, EmptyState, Skeleton } from "@wakeel/ui";
import { Plus } from "lucide-react";
import { useState } from "react";
import { useTaskAction, useTasks } from "../../api/crm";
import { useLocale, useT } from "../../i18n";
import { ProblemBanner } from "../../shell/ProblemBanner";
import { CreateTaskDialog } from "./CreateTaskDialog";
import { TASK_TYPE_LABEL } from "./model";

/** One task as a row: a box to finish it, what to do, and one line of facts. */
export function TaskRow({ workspaceId, task }: { workspaceId: string; task: Task }) {
  const t = useT();
  const { locale } = useLocale();
  const act = useTaskAction(workspaceId);
  const done = task.status !== "open";
  const due = task.dueAt
    ? new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(new Date(task.dueAt))
    : null;
  return (
    <div className="wk-list-row">
      <input
        type="checkbox"
        className="size-icon shrink-0 accent-accent"
        aria-label={t(task.status === "done" ? "crm.task.reopen" : "crm.task.complete", { title: task.title })}
        checked={task.status === "done"}
        disabled={act.isPending || task.status === "cancelled"}
        onChange={() => act.mutate({ task, path: task.status === "done" ? "reopen" : "complete" })}
      />
      <span className="wk-list-row__text">
        <bdi dir="auto" className={`wk-list-row__title ${done ? "line-through" : ""}`}>
          {task.title}
        </bdi>
        <span className="wk-list-row__meta">
          <span>{t(TASK_TYPE_LABEL[task.type] ?? "crm.taskType.other")}</span>
          {due ? <span>{due}</span> : null}
        </span>
        {act.isError ? <ProblemBanner error={act.error} /> : null}
      </span>
      {task.overdue ? <Badge tone="error">{t("crm.task.overdue")}</Badge> : null}
      {!task.overdue && task.reminding ? <Badge tone="warning">{t("crm.task.reminding")}</Badge> : null}
      {task.priority === "urgent" || task.priority === "high" ? (
        <Badge tone="warning">{t(`crm.priority.${task.priority}`)}</Badge>
      ) : null}
    </div>
  );
}

/** The tasks of one deal, with a way to add one. */
export function TaskList({
  workspaceId,
  dealId,
  contactId,
}: {
  workspaceId: string;
  dealId: string;
  contactId: string;
}) {
  const t = useT();
  const tasks = useTasks(workspaceId, { scope: "all", dealId, includeDone: true });
  const [adding, setAdding] = useState(false);
  return (
    <div className="wk-block">
      {tasks.isError ? (
        <ProblemBanner error={tasks.error} />
      ) : tasks.isPending ? (
        <Skeleton className="h-9 w-full" />
      ) : tasks.data.length === 0 ? (
        <EmptyState title={t("crm.tasks.dealEmpty")} />
      ) : (
        <Card flush label={t("crm.section.tasks")}>
          {tasks.data.map((task) => (
            <TaskRow key={task.id} workspaceId={workspaceId} task={task} />
          ))}
        </Card>
      )}
      <div>
        <Button icon={<Plus className="size-icon" aria-hidden="true" />} onClick={() => setAdding(true)}>
          {t("crm.tasks.add")}
        </Button>
      </div>
      <CreateTaskDialog
        workspaceId={workspaceId}
        open={adding}
        dealId={dealId}
        contactId={contactId}
        onClose={() => setAdding(false)}
      />
    </div>
  );
}
