import type { TicketPriority } from "@wakeel/contracts/browser";
import { Button, Dialog, Field, Input, Select, Textarea } from "@wakeel/ui";
import { fieldErrors } from "@wakeel/web/api";
import { type FormEvent, useState } from "react";
import { useCreateTicket } from "../../api/tickets";
import { ProblemBanner } from "../../shell/ProblemBanner";
import { useTicketsT } from "./copy";
import { TICKET_PRIORITIES } from "./model";

/** A ticket a person opens, on its own or about the conversation in front of them. */
export function CreateTicketDialog({
  workspaceId,
  open,
  threadId,
  onClose,
  onCreated,
}: {
  workspaceId: string;
  open: boolean;
  threadId?: string | undefined;
  onClose: () => void;
  onCreated?: (ticketId: string) => void;
}) {
  const t = useTicketsT();
  const create = useCreateTicket(workspaceId);
  const [subject, setSubject] = useState("");
  const [summary, setSummary] = useState("");
  const [priority, setPriority] = useState<TicketPriority>("normal");
  const errors = fieldErrors(create.error);
  const close = () => {
    create.reset();
    setSubject("");
    setSummary("");
    setPriority("normal");
    onClose();
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    create.mutate(
      {
        subject,
        priority,
        ...(summary.trim() ? { summary } : {}),
        ...(threadId ? { threadId: threadId as never } : {}),
      },
      {
        onSuccess: (ticket) => {
          close();
          onCreated?.(ticket.id);
        },
      },
    );
  };
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => !o && close()}
      title={t("tickets.new")}
      footer={
        <>
          <Button size="large" onClick={close}>
            {t("tickets.cancel")}
          </Button>
          <Button
            type="submit"
            form="ticket-form"
            variant="primary"
            size="large"
            disabled={create.isPending || subject.trim().length === 0}
          >
            {t("tickets.create")}
          </Button>
        </>
      }
    >
      <form id="ticket-form" className="flex flex-col gap-5" onSubmit={submit} noValidate>
        {create.isError && Object.keys(errors).length === 0 ? <ProblemBanner error={create.error} /> : null}
        <Field label={t("tickets.field.subject")} error={errors["subject"]}>
          {(p) => (
            <Input {...p} dir="auto" maxLength={200} value={subject} onChange={(e) => setSubject(e.target.value)} />
          )}
        </Field>
        <Field label={t("tickets.field.summary")} error={errors["summary"]}>
          {(p) => (
            <Textarea {...p} dir="auto" maxLength={2000} value={summary} onChange={(e) => setSummary(e.target.value)} />
          )}
        </Field>
        <Field label={t("tickets.col.priority")}>
          {(p) => (
            <Select {...p} value={priority} onChange={(e) => setPriority(e.target.value as TicketPriority)}>
              {TICKET_PRIORITIES.map((x) => (
                <option key={x} value={x}>
                  {t(`tickets.priority.${x}`)}
                </option>
              ))}
            </Select>
          )}
        </Field>
      </form>
    </Dialog>
  );
}
