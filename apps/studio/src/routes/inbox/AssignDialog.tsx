import { Button, Dialog, Field, Select } from "@wakeel/ui";
import { type FormEvent, useState } from "react";
import { useAssign, useMe } from "../../api/inbox";
import { ProblemBanner } from "../../shell/ProblemBanner";
import { useFilesT } from "./files-copy";

/**
 * Who may hold a conversation: the roles that can reply (ADR-113 §6), unless the member may open Studio
 * only (ADR-136). The server checks it too.
 */
const CAN_REPLY = new Set(["owner", "admin", "builder", "agent"]);

export function AssignDialog({
  workspaceId,
  threadId,
  owner,
  onClose,
}: {
  workspaceId: string;
  threadId: string;
  owner: string | null;
  onClose: () => void;
}) {
  const f = useFilesT();
  const me = useMe(workspaceId);
  const assign = useAssign(workspaceId, threadId);
  const [to, setTo] = useState(owner ?? "");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    assign.mutate({ membershipId: to || null }, { onSuccess: onClose });
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={f("assign.title")}
      description={f("assign.about")}
      footer={
        <>
          <Button size="large" onClick={onClose}>
            {f("assign.cancel")}
          </Button>
          <Button
            type="submit"
            form="assign-form"
            variant="primary"
            size="large"
            disabled={assign.isPending || to === (owner ?? "")}
          >
            {f("assign.confirm")}
          </Button>
        </>
      }
    >
      <form id="assign-form" className="flex flex-col gap-5" onSubmit={submit} noValidate>
        {assign.isError ? <ProblemBanner error={assign.error} /> : null}
        <Field label={f("assign.to")}>
          {(p) => (
            <Select {...p} value={to} onChange={(e) => setTo(e.target.value)}>
              <option value="">{f("assign.nobody")}</option>
              {me.members
                .filter((m) => CAN_REPLY.has(m.role) && m.access !== "studio")
                .map((m) => {
                  const name = m.name || m.email;
                  return (
                    <option key={m.id} value={m.id}>
                      {m.id === me.membershipId ? f("assign.me", { name }) : name}
                    </option>
                  );
                })}
            </Select>
          )}
        </Field>
      </form>
    </Dialog>
  );
}
