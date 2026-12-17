import type { Task } from "@wakeel/contracts/browser";
import { Badge, Button, EmptyState, Skeleton } from "@wakeel/ui";
import { Plus } from "lucide-react";
import { useState } from "react";
import { useTaskAction, useTasks } from "../../api/crm";
import { useLocale, useT } from "../../i18n";
import { ProblemBanner } from "../../shell/ProblemBanner";
import { CreateTaskDialog } from "./CreateTaskDialog";
import { TASK_TYPE_LABEL } from "./model";

/** One task as a row: a box to finish it, what to do, when, and how it is going. */
export function TaskRow({ workspaceId, task }: { workspaceId: string; task: Task }) {
  const t = useT();
  const { locale } = useLocale();
  const act = useTaskAction(workspaceId);
  const done = task.status !== "open";
  const due = task.dueAt
    ? new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(new Date(task.dueAt))
    : null;
  return (
    <div className="wk-task-row">
      <input
        type="checkbox"
        className="mt-1 size-icon shrink-0 accent-accent"
        aria-label={t(task.status === "done" ? "crm.task.reopen" : "crm.task.complete", { title: task.title })}
        checked={task.status === "done"}
        disabled={act.isPending || task.status === "cancelled"}
        onChange={() => act.mutate({ task, path: task.status === "done" ? "reopen" : "complete" })}
      />
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <bdi dir="auto" className={`text-body ${done ? "text-tertiary line-through" : "text-primary"}`}>
          {task.title}
        </bdi>
        <span className="flex flex-wrap items-center gap-2 text-small text-secondary">
          <span>{t(TASK_TYPE_LABEL[task.type] ?? "crm.taskType.other")}</span>
          {due ? <span>{due}</span> : null}
          {task.overdue ? <Badge tone="error">{t("crm.task.overdue")}</Badge> : null}
          {!task.overdue && task.reminding ? <Badge tone="warning">{t("crm.task.reminding")}</Badge> : null}
          {task.priority === "urgent" || task.priority === "high" ? (
            <Badge tone="warning">{t(`crm.priority.${task.priority}`)}</Badge>
          ) : null}
        </span>
        {act.isError ? <ProblemBanner error={act.error} /> : null}
      </span>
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
    <>
      {tasks.isError ? (
        <ProblemBanner error={tasks.error} />
      ) : tasks.isPending ? (
        <Skeleton className="h-5 w-full" />
      ) : tasks.data.length === 0 ? (
        <EmptyState title={t("crm.tasks.dealEmpty")} />
      ) : (
        <div className="flex flex-col divide-y divide-hairline rounded-lg border border-hairline bg-surface">
          {tasks.data.map((task) => (
            <TaskRow key={task.id} workspaceId={workspaceId} task={task} />
          ))}
        </div>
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
    </>
  );
}
