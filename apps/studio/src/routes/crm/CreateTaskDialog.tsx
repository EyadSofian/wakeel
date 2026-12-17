import { Button, Dialog, Field, Input, Select, Textarea } from "@wakeel/ui";
import { fieldErrors } from "@wakeel/web/api";
import { type FormEvent, useState } from "react";
import { useCreateTask } from "../../api/crm";
import { useMe } from "../../api/inbox";
import { useT } from "../../i18n";
import { ProblemBanner } from "../../shell/ProblemBanner";
import { localToIso, PRIORITY_LABEL, TASK_TYPE_LABEL } from "./model";

const TYPES = ["follow_up", "call", "whatsapp", "email", "meeting", "proposal", "other"] as const;
const PRIORITIES = ["low", "normal", "high", "urgent"] as const;

/** A task for a person, optionally about a deal, a contact or a conversation, with an optional reminder. */
export function CreateTaskDialog({
  workspaceId,
  open,
  dealId,
  contactId,
  threadId,
  title: initialTitle = "",
  onClose,
}: {
  workspaceId: string;
  open: boolean;
  dealId?: string | undefined;
  contactId?: string | undefined;
  threadId?: string | undefined;
  title?: string | undefined;
  onClose: () => void;
}) {
  const t = useT();
  const create = useCreateTask(workspaceId);
  const me = useMe(workspaceId);
  const [title, setTitle] = useState(initialTitle);
  const [description, setDescription] = useState("");
  const [type, setType] = useState<(typeof TYPES)[number]>("follow_up");
  const [priority, setPriority] = useState<(typeof PRIORITIES)[number]>("normal");
  const [due, setDue] = useState("");
  const [remind, setRemind] = useState("");
  const [assignee, setAssignee] = useState("");
  const errors = fieldErrors(create.error);
  const close = () => {
    create.reset();
    setTitle(initialTitle);
    setDescription("");
    setDue("");
    setRemind("");
    onClose();
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const dueAt = localToIso(due);
    const remindAt = localToIso(remind);
    create.mutate(
      {
        title,
        type,
        priority,
        ...(description.trim() ? { description } : {}),
        ...(dueAt ? { dueAt } : {}),
        ...(remindAt ? { remindAt } : {}),
        ...(assignee ? { assigneeMembershipId: assignee as never } : {}),
        ...(dealId ? { dealId: dealId as never } : {}),
        ...(contactId ? { contactId: contactId as never } : {}),
        ...(threadId ? { threadId: threadId as never } : {}),
      },
      { onSuccess: close },
    );
  };
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => !o && close()}
      title={t("crm.task.new")}
      footer={
        <>
          <Button size="large" onClick={close}>
            {t("crm.cancel")}
          </Button>
          <Button type="submit" form="task-form" variant="primary" size="large" disabled={create.isPending}>
            {t("crm.task.create")}
          </Button>
        </>
      }
    >
      <form id="task-form" className="flex flex-col gap-5" onSubmit={submit} noValidate>
        {create.isError && Object.keys(errors).length === 0 ? <ProblemBanner error={create.error} /> : null}
        <Field label={t("crm.field.title")} error={errors["title"]}>
          {(p) => <Input {...p} dir="auto" value={title} onChange={(e) => setTitle(e.target.value)} />}
        </Field>
        <Field label={t("crm.field.description")}>
          {(p) => <Textarea {...p} dir="auto" value={description} onChange={(e) => setDescription(e.target.value)} />}
        </Field>
        <div className="grid grid-cols-2 gap-4">
          <Field label={t("crm.field.type")}>
            {(p) => (
              <Select {...p} value={type} onChange={(e) => setType(e.target.value as typeof type)}>
                {TYPES.map((x) => (
                  <option key={x} value={x}>
                    {t(TASK_TYPE_LABEL[x] ?? "crm.taskType.other")}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label={t("crm.field.priority")}>
            {(p) => (
              <Select {...p} value={priority} onChange={(e) => setPriority(e.target.value as typeof priority)}>
                {PRIORITIES.map((x) => (
                  <option key={x} value={x}>
                    {t(PRIORITY_LABEL[x] ?? "crm.priority.normal")}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-4">
          <Field label={t("crm.field.due")} error={errors["dueAt"]}>
            {(p) => (
              <Input {...p} dir="ltr" type="datetime-local" value={due} onChange={(e) => setDue(e.target.value)} />
            )}
          </Field>
          <Field label={t("crm.field.remind")} help={t("crm.field.remindHelp")} error={errors["remindAt"]}>
            {(p) => (
              <Input
                {...p}
                dir="ltr"
                type="datetime-local"
                value={remind}
                onChange={(e) => setRemind(e.target.value)}
              />
            )}
          </Field>
        </div>
        <Field label={t("crm.field.assignee")} help={t("crm.field.assigneeHelp")}>
          {(p) => (
            <Select {...p} value={assignee} onChange={(e) => setAssignee(e.target.value)}>
              <option value="">{t("crm.field.assigneeMe")}</option>
              {me.members
                .filter((m) => m.id !== me.membershipId)
                .map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name ?? m.email}
                  </option>
                ))}
            </Select>
          )}
        </Field>
      </form>
    </Dialog>
  );
}
